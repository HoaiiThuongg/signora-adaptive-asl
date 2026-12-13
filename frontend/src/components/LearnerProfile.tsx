import { useEffect, useId, useState } from 'react'
import { api } from '../api/client'
import type { User } from '../api/types'

const actionClass = 'inline-flex items-center justify-center rounded-full bg-amber-200 px-5 py-2.5 text-sm font-semibold text-slate-950 hover:bg-amber-100 disabled:opacity-50'

export default function LearnerProfile({ user, onChange }: { user: User | null; onChange: (user: User) => void }) {
  const learnerId = useId()
  const [users, setUsers] = useState<User[]>([])
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    void api.getUsers().then((list) => { if (active) setUsers(list) }, () => {
      if (active) setError('Chưa tải được danh sách hồ sơ.')
    })
    return () => { active = false }
  }, [])

  async function create() {
    if (saving || !name.trim()) return
    setSaving(true)
    setError('')
    try {
      const created = await api.createUser(name.trim())
      setUsers((list) => [...list, created])
      onChange(created)
      setName('')
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Chưa tạo được hồ sơ.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="mt-5 border-t border-white/10 pt-4">
      <label className="block text-sm font-medium" htmlFor={learnerId}>Hồ sơ lưu kết quả</label>
      <select id={learnerId} value={user?.user_id ?? ''} onChange={(event) => {
        const selected = users.find((entry) => entry.user_id === Number(event.target.value))
        if (selected) onChange(selected)
      }} className="mt-2 w-full rounded-lg border border-white/15 bg-slate-950 p-2 text-sm">
        <option value="" disabled>Chọn hồ sơ</option>
        {user && !users.some((entry) => entry.user_id === user.user_id) && <option value={user.user_id}>{user.display_name}</option>}
        {users.map((entry) => <option key={entry.user_id} value={entry.user_id}>{entry.display_name}</option>)}
      </select>
      <form className="mt-2 flex flex-wrap gap-2" onSubmit={(event) => { event.preventDefault(); void create() }}>
        <input aria-label="Tên hồ sơ mới" placeholder="Tên hồ sơ mới" maxLength={80} value={name} onChange={(event) => setName(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-white/15 bg-slate-950 p-2 text-sm" />
        <button className={actionClass} disabled={saving || !name.trim()}>Tạo hồ sơ</button>
      </form>
      {error && <p role="status" className="mt-2 text-sm text-amber-200">{error}</p>}
    </section>
  )
}

