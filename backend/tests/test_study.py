import csv
from contextlib import redirect_stdout
from io import StringIO
from argparse import Namespace
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import TestCase
from unittest.mock import patch
from uuid import uuid4

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import NullPool

from app.api.v1.endpoints.study import access_digest
from app.core.config import settings
from app.core.database import get_db
from app.core.study_admin_auth import password_digest
from app.main import app
from app.models.lesson import Lesson
from app.models.lesson_item import LessonItem
from app.models.study import StudyParticipant, StudyRun
from app.models.version import Version
from app.study_admin import export, provision


class StudyFlowTest(TestCase):
    def test_fixed_adaptive_resume_and_duplicate_attempts(self):
        with TemporaryDirectory() as temporary:
            file = (Path(temporary) / "study.db").as_posix()
            sync_url = f"sqlite:///{file}"
            with patch.object(settings, "DATABASE_URL", sync_url):
                command.upgrade(Config("alembic.ini"), "head")
            sync_engine = create_engine(sync_url, poolclass=NullPool)
            code = "test-fixed-adaptive-code"
            other_code = "test-other-participant-code"
            with Session(sync_engine) as db:
                db.add_all([
                    Version(id=1, code="v1", name="Alphabet", order_index=1),
                    Version(id=2, code="v2", name="Words", order_index=2),
                ])
                db.add(Lesson(id=1, version_id=1, title="Letters", order_index=1))
                db.add_all([
                    LessonItem(id=index, lesson_id=1, sign_label=label,
                               item_type="static", reference_data={}, media={}, steps=[], order_index=index)
                    for index, label in [(1, "A"), (2, "B"), (4, "P")]
                ])
                db.add(LessonItem(id=3, lesson_id=1, sign_label="NO", item_type="dynamic",
                                  reference_data={}, media={}, steps=[], order_index=3))
                db.add_all([
                    StudyParticipant(code="P01", access_digest=access_digest(code)),
                    StudyParticipant(code="P02", access_digest=access_digest(other_code), questionnaire={"clarity": 2}),
                ])
                db.flush()
                db.add_all([
                    StudyRun(id=1, participant_code="P01", run_order=1, condition="fixed", sign_set="A", item_ids=[1]),
                    StudyRun(id=2, participant_code="P01", run_order=2, condition="adaptive", sign_set="B", item_ids=[2]),
                ])
                db.commit()
            sync_engine.dispose()
            engine = create_async_engine(f"sqlite+aiosqlite:///{file}")
            sessions = async_sessionmaker(engine, expire_on_commit=False)

            async def test_db():
                async with sessions() as db:
                    yield db

            app.dependency_overrides[get_db] = test_db
            try:
                with TestClient(app) as client:
                    self.exercise_study(client, code, other_code)
                    assert client.portal is not None
                    output = Path(temporary) / "results.csv"
                    with patch("app.study_admin.AsyncSessionLocal", sessions):
                        client.portal.call(export, Namespace(output=output))
                        args = Namespace(participant="p03", assignment=4, set_a=[1], set_b=[2])
                        issued = StringIO()
                        with redirect_stdout(issued):
                            client.portal.call(provision, args)
                        self.assertTrue(issued.getvalue().startswith("P03: "))
                        issued_code = issued.getvalue().split(": ", 1)[1].strip()
                        first = client.post("/api/v1/study/resume", json={"code": issued_code}).json()
                        self.assertEqual((first["condition"], first["item_id"]), ("adaptive", 2))
                        async def duplicate_code_message():
                            try:
                                await provision(args)
                            except SystemExit as error:
                                return str(error)
                            self.fail("Provisioning reused a participant code")

                        self.assertIn("mã người tham gia", client.portal.call(duplicate_code_message).lower())
                    with output.open(encoding="utf-8-sig", newline="") as stream:
                        rows = list(csv.DictReader(stream))
                    self.assertEqual(len(rows), 9)
                    self.assertEqual([row["sequence"] for row in rows if row["condition"] == "fixed"], ["1", "2", "3"])
                    async def seed_legacy_run():
                        async with sessions() as db:
                            db.add(StudyRun(participant_code="P02", run_order=1, condition="fixed",
                                            sign_set="A", item_ids=[3, 4, 2]))
                            await db.commit()

                    client.portal.call(seed_legacy_run)
                    legacy_access = {"code": other_code}
                    legacy_run = client.post("/api/v1/study/resume", json=legacy_access).json()
                    started = client.post("/api/v1/study/start", json={**legacy_access, "run_id": legacy_run["run_id"]})
                    self.assertEqual(started.status_code, 200, started.text)
                    self.assertEqual((started.json()["item_id"], started.json()["revision"]), (2, 2))
                    self.exercise_coordinator(client)
                    self.assertEqual(rows[1]["status"], "ai_request_failed")
                    self.assertEqual(rows[1]["valid_number"], "")
                    self.assertEqual(rows[-1]["helpfulness"], "5")
                    client.portal.call(engine.dispose)
            finally:
                del app.dependency_overrides[get_db]

    def exercise_coordinator(self, client):
        prefix = "/api/v1/study-admin"
        headers = {"X-Study-Admin": "1"}
        password = "test-coordinator-password"
        salt = bytes(range(16))
        digest = f"{salt.hex()}:{password_digest(password, salt).hex()}"
        with patch.object(settings, "STUDY_ADMIN_ACCOUNTS", {"coordinator": digest}), \
             patch.object(settings, "STUDY_ADMIN_SECURE_COOKIE", False):
            for path in ("/overview", "/catalog", "/export/detail", "/export/summary"):
                self.assertEqual(client.get(prefix + path).status_code, 401)
            credentials = {"username": "coordinator", "password": password}
            self.assertEqual(client.post(prefix + "/login", json=credentials).status_code, 403)
            login = client.post(prefix + "/login", json=credentials, headers=headers)
            self.assertEqual(login.status_code, 200)
            self.assertIn("HttpOnly", login.headers["set-cookie"])
            overview = client.get(prefix + "/overview").json()
            self.assertGreaterEqual(overview["paired_count"], 1)
            self.assertEqual(len(client.get(prefix + "/catalog").json()), 3)
            issue = dict(participant="P04", assignment=1, set_a=[1], set_b=[2])
            self.assertEqual(client.post(prefix + "/participants", json=issue).status_code, 403)
            issued = client.post(prefix + "/participants", json=issue, headers=headers)
            self.assertEqual(issued.status_code, 200)
            old_code = issued.json()["access_code"]
            rotated = client.post(prefix + "/participants/P04/rotate", headers=headers)
            self.assertEqual(rotated.status_code, 200)
            self.assertEqual(client.post("/api/v1/study/resume", json={"code": old_code}).status_code, 404)
            self.assertEqual(client.post("/api/v1/study/resume", json={"code": rotated.json()["access_code"]}).status_code, 200)
            for kind in ("detail", "summary"):
                export_response = client.get(prefix + f"/export/{kind}")
                self.assertEqual(export_response.status_code, 200)
                self.assertIn("P04", export_response.text)
                self.assertNotIn(rotated.json()["access_code"], export_response.text)
            paired = client.get(prefix + "/export/paired")
            self.assertEqual(paired.status_code, 200)
            self.assertIn("P01", paired.text)
            self.assertNotIn("P04", paired.text)
            profile = next(p["profile"] for p in overview["participants"] if p["code"] == "P01")
            self.assertEqual(profile["experience"], "none")
            self.assertEqual(overview["questionnaire_stats"]["clarity"], {"count": 1, "mean": 2})
            modern = overview["questionnaire_by_version"]["2"]["items"]
            self.assertEqual(modern["clarity"]["mean"], 5)
            self.assertEqual(modern["appearance"]["distribution"], [0, 0, 1, 0, 0])
            self.assertEqual(modern["adaptive_detail"]["mean"], 4)
            self.assertEqual((modern["adaptive_timing"]["count"], modern["adaptive_timing"]["not_applicable"]), (0, 1))
            questionnaire = client.get(prefix + "/export/questionnaire")
            self.assertEqual(questionnaire.status_code, 200)
            answers = list(csv.DictReader(StringIO(questionnaire.text.lstrip("\ufeff"))))
            self.assertEqual(len(answers), 2)
            self.assertEqual((answers[0]["participant"], answers[0]["appearance"], answers[0]["adaptive_detail"]),
                             ("P01", "3", "4"))
            self.assertEqual(answers[0]["engagement"], "")
            self.assertEqual((answers[0]["survey_version"], answers[0]["adaptive_timing"]), ("2", "N/A"))
            self.assertEqual((answers[1]["survey_version"], answers[1]["clarity"]), ("1", "2"))
            outside_library = {"title": "Apple", "label": "APPLE", "item_type": "dynamic", "difficulty": 2}
            self.assertEqual(client.post(prefix + "/lessons", json=outside_library, headers=headers).status_code, 422)
            for label in ("J", "Z", "THANK YOU", "BYE"):
                payload = {"title": label, "label": label, "item_type": "dynamic", "difficulty": 2}
                self.assertEqual(client.post(prefix + "/lessons", json=payload, headers=headers).status_code, 201)
            catalog = client.get(prefix + "/catalog").json()
            ids = {item["label"]: item["id"] for item in catalog if item["item_type"] == "dynamic"}
            self.assertEqual(set(ids), {"J", "Z", "THANK YOU", "BYE"})
            mixed = dict(participant="P05", assignment=1, set_a=[1, ids["THANK YOU"]], set_b=[2, ids["BYE"]])
            self.assertEqual(client.post(prefix + "/participants", json={**mixed, "set_a": [1, 3]}, headers=headers).status_code, 422)
            for label, set_a in (("J", [1, ids["J"]]), ("Z", [1, ids["Z"]]), ("P", [4, ids["THANK YOU"]])):
                rejected = client.post(prefix + "/participants", json={**mixed, "set_a": set_a}, headers=headers)
                self.assertEqual(rejected.status_code, 422)
                self.assertIn(f": {label}.", rejected.json()["message"])
            availability = prefix + f"/catalog/{ids['J']}/availability"
            self.assertEqual(client.post(availability, json={"enabled": True}).status_code, 403)
            switched = client.post(availability, json={"enabled": True}, headers=headers)
            self.assertEqual(switched.json(), {"canonical_label": "J", "study_enabled": True})
            j_item = next(item for item in client.get(prefix + "/catalog").json() if item["label"] == "J")
            self.assertTrue(j_item["study_enabled"])
            self.assertEqual(client.post(prefix + "/participants", json={
                **mixed, "participant": "P06", "set_a": [1, ids["J"]],
            }, headers=headers).status_code, 200)
            self.assertFalse(client.post(availability, json={"enabled": False}, headers=headers).json()["study_enabled"])
            word_availability = prefix + f"/catalog/{ids['THANK YOU']}/availability"
            self.assertFalse(client.post(word_availability, json={"enabled": False}, headers=headers).json()["study_enabled"])
            self.assertEqual(client.post(prefix + "/participants", json=mixed, headers=headers).status_code, 422)
            self.assertTrue(client.post(word_availability, json={"enabled": True}, headers=headers).json()["study_enabled"])
            self.assertEqual(client.post(prefix + "/participants", json={**mixed, "set_b": [ids["THANK YOU"]]}, headers=headers).status_code, 422)
            issued_mixed = client.post(prefix + "/participants", json=mixed, headers=headers)
            self.assertEqual(issued_mixed.status_code, 200, issued_mixed.text)
            access = {"code": issued_mixed.json()["access_code"]}
            def study_post(route, payload, status=200):
                response = client.post("/api/v1/study/" + route, json={**access, **payload})
                self.assertEqual(response.status_code, status, response.text)
                return response.json()
            block = study_post("enroll", {
                "name": "Mixed Test", "age": 23, "experience": "none", "camera_experience": "sometimes", "consent": True,
            })
            for expected, valid in (([1, ids["THANK YOU"]], True), ([2, ids["BYE"]], False)):
                run_id = block["run_id"]
                current = study_post("start", {"run_id": run_id})
                for expected_id in expected:
                    self.assertEqual(current["item_id"], expected_id)
                    def attempt(status, *, client_id=None, expected_status=200, **fields):
                        return study_post("attempt", {"run_id": run_id, "observation": {
                            "client_id": client_id or str(uuid4()),
                            "revision": current["revision"], "item_id": expected_id,
                            "status": status, **fields,
                        }}, expected_status)

                    if expected_id in (ids["THANK YOU"], ids["BYE"]):
                        status = "recognized" if valid else "no_hand"
                        for _ in range(4):
                            attempt(status, is_correct=False if valid else None)
                            current = study_post("resume", {})
                        self.assertEqual((current["valid_count"], current["ungraded_count"]),
                                         (4, 0) if valid else (0, 4))
                        skip_payload = {"run_id": run_id, "client_id": str(uuid4()),
                                        "revision": current["revision"], "item_id": expected_id}
                        skipped = study_post("skip", skip_payload)
                        self.assertIsNone(skipped["attempt_no"])
                        self.assertTrue(skipped["item_finished"])
                        self.assertEqual(study_post("skip", skip_payload), skipped)
                    elif valid:
                        attempt("bad_status_from_ai", expected_status=422)
                        self.assertTrue(study_post("skip", {
                            "run_id": run_id, "client_id": str(uuid4()),
                            "revision": current["revision"], "item_id": expected_id,
                            "exception": "observation_rejected",
                        })["item_finished"])
                    else:
                        attempt("recognized", is_correct=True, duration_ms=1200)
                    current = study_post("resume", {})
                self.assertEqual(current["survey_item_types"], ["dynamic"] if valid else ["static", "dynamic"])
                if valid:
                    study_post("survey", {"run_id": run_id, "helpfulness": 4,
                                          "ratings_by_type": {"static": {"ease": 5}}}, status=422)
                ratings = {"dynamic": {"ease": 2, "helpfulness": 3}} if valid else {
                    "static": {"ease": 5, "helpfulness": 4}, "dynamic": {"ease": 4, "helpfulness": 5},
                }
                block = study_post("survey", {"run_id": run_id, "helpfulness": 4, "ratings_by_type": ratings})
            self.assertEqual(block["phase"], "done")
            study_post("questionnaire", {"version": 2, "comment": "  =Ý kiến về phần động  "})
            updated_overview = client.get(prefix + "/overview").json()
            ratings = updated_overview["feedback_ratings"]
            self.assertEqual(ratings["fixed"]["dynamic"]["ease"], {"mean": 2, "count": 1})
            self.assertEqual(ratings["fixed"]["static"]["ease"], {"mean": None, "count": 0})
            self.assertEqual(ratings["adaptive"]["static"]["ease"], {"mean": 5, "count": 1})
            self.assertEqual(ratings["adaptive"]["dynamic"]["helpfulness"], {"mean": 5, "count": 1})
            self.assertEqual(updated_overview["practice_comments"], [
                {"participant": "P05", "comment": "=Ý kiến về phần động"},
            ])
            survey_export = client.get(prefix + "/export/questionnaire").text.lstrip("\ufeff")
            comment_row = next(row for row in csv.DictReader(StringIO(survey_export)) if row["participant"] == "P05")
            self.assertEqual(comment_row["comment"], "'=Ý kiến về phần động")
            self.assertEqual(updated_overview["practice_incidents"]["skipped"], 3)
            self.assertEqual(updated_overview["practice_incidents"]["counts"]["observation_rejected"], 1)
            self.assertEqual(updated_overview["practice_incidents"]["counts"]["no_hand"], 4)
            self.assertEqual(updated_overview["practice_incidents"]["counts"]["outside_lesson_catalog"], 1)
            self.assertEqual(updated_overview["practice_incidents"]["counts"]["excluded_study_letter"], 1)
            detail = client.get(prefix + "/export/detail").text
            self.assertIn("skip_exception", detail)
            self.assertIn("observation_rejected", detail)
            dynamic = updated_overview["analysis_by_type"]["dynamic"]
            self.assertEqual(dynamic["paired_count"], 1)
            self.assertEqual(dynamic["analysis"]["adaptive"]["signs_correct"], 0)
            self.assertEqual(dynamic["analysis"]["adaptive"]["ungraded_rate"], 1)
            self.assertEqual(dynamic["analysis"]["fixed"]["ungraded_rate"], 0)
            summary = client.get(prefix + "/export/summary").text
            self.assertIn(",dynamic,", summary)
            fixed_dynamic = next(row for row in csv.DictReader(StringIO(summary.lstrip("\ufeff")))
                                 if row["participant"] == "P05" and row["item_type"] == "dynamic" and row["condition"] == "fixed")
            self.assertEqual((fixed_dynamic["ease_rating"], fixed_dynamic["feedback_helpfulness_rating"]), ("2", "3"))
            stats_url = prefix + "/participants/P05/statistics"
            self.assertEqual(client.post(stats_url, json={"enabled": False}).status_code, 403)
            disabled = client.post(stats_url, json={"enabled": False}, headers=headers)
            self.assertEqual(disabled.json(), {"code": "P05", "statistics_enabled": False})
            filtered = client.get(prefix + "/overview").json()
            self.assertEqual(filtered["paired_count"], updated_overview["paired_count"] - 1)
            self.assertEqual(filtered["statistics_excluded_count"], 1)
            self.assertEqual(filtered["practice_comments"], [])
            self.assertEqual(filtered["feedback_ratings"]["fixed"]["dynamic"]["ease"]["count"], 0)
            p05 = next(p for p in filtered["participants"] if p["code"] == "P05")
            self.assertFalse(p05["statistics_enabled"])
            self.assertEqual(len(p05["runs"]), 2)
            self.assertEqual(study_post("resume", {})["phase"], "done")
            for kind in ("summary", "detail", "paired", "questionnaire"):
                self.assertNotIn("P05,", client.get(prefix + f"/export/{kind}").text)
            self.assertTrue(client.post(stats_url, json={"enabled": True}, headers=headers).json()["statistics_enabled"])
            self.assertIn("P05,", client.get(prefix + "/export/paired").text)
            self.assertEqual(client.post(prefix + "/logout", headers=headers).status_code, 200)
            self.assertEqual(client.get(prefix + "/overview").status_code, 401)

    def exercise_study(self, client, code, other_code):
        def post(route, body, expected=200):
            response = client.post(f"/api/v1/study/{route}", json=body)
            self.assertEqual(response.status_code, expected, response.text)
            return response.json()

        auth = {"code": code}
        fixed = {**auth, "run_id": 1}
        adaptive = {**auth, "run_id": 2}

        def record(run, revision, item, **fields):
            return {
                **run,
                "observation": {"client_id": str(uuid4()), "revision": revision, "item_id": item, **fields},
            }

        self.assertEqual(post("resume", auth)["profile_complete"], False)
        profile = {**auth, "name": "Study Tester", "age": 21, "experience": "none",
                   "camera_experience": "sometimes", "consent": True}
        self.assertTrue(post("enroll", profile)["profile_complete"])
        post("questionnaire", {**auth, "answers": {"clarity": 5}}, 409)
        self.assertEqual(post("resume", auth)["phase"], "ready")
        post("start", adaptive, 409)
        post("start", {**fixed, "code": other_code}, 404)
        self.assertEqual(post("start", fixed)["condition"], "fixed")
        post("attempt", record(fixed, 0, 2, status="recognized", is_correct=False), 409)
        post("attempt", record(fixed, 0, 1, status="recognized", is_correct=False, feedback_level_shown=2), 422)

        wrong = record(fixed, 0, 1, status="recognized", is_correct=False, feedback_level_shown=1,
                       history={"H": {"level": 1, "attempts": 1, "recent": ["wrong"],
                                      "last_feedback_level": 1, "feedbacks_shown": 1}})
        with ThreadPoolExecutor(max_workers=2) as pool:
            receipts = list(pool.map(lambda _: post("attempt", wrong), range(2)))
        self.assertEqual(receipts, [{"attempt_no": 1, "revision": 1, "item_finished": False}] * 2)
        post("attempt", record(fixed, 0, 1, status="recognized", is_correct=True), 409)
        failure = post("attempt", record(fixed, 1, 1, status="ai_request_failed"))
        self.assertIsNone(failure["attempt_no"])
        self.assertEqual(post("resume", auth)["valid_count"], 1)
        correct = record(fixed, 2, 1, status="recognized", is_correct=True)
        self.assertEqual(post("attempt", correct)["attempt_no"], 2)
        self.assertEqual(post("attempt", correct)["attempt_no"], 2)
        self.assertEqual(post("resume", auth)["phase"], "survey")
        self.assertEqual(post("survey", {**fixed, "helpfulness": 4})["condition"], "adaptive")
        self.assertEqual(post("start", adaptive)["history"], {})
        for revision in range(6):
            observation = record(adaptive, revision, 2, status="recognized",
                                 is_correct=False, feedback_level_shown=min(revision + 1, 3))
            self.assertEqual(post("attempt", observation)["item_finished"], revision == 5)
        self.assertFalse(post("resume", auth).get("questionnaire_submitted", False))
        post("questionnaire", {**auth, "answers": {"adaptive_detail": 6}}, 422)
        post("questionnaire", {**auth, "version": 2, "answers": {
            "clarity": 5, "appearance": 3, "adaptive_detail": 4, "adaptive_timing": None,
        }})
        completed = post("survey", {**adaptive, "helpfulness": 5})
        self.assertEqual((completed["phase"], completed["adaptive_run_order"]), ("done", 2))
        self.assertEqual(post("resume", auth)["phase"], "done")
