import { useId, useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'

export default function PasswordField({ name = 'password', label = 'Password', fresh = false }) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  return <div>
    <label htmlFor={id}>{label}</label>
    <div className="relative">
      <input id={id} name={name} type={visible ? 'text' : 'password'} required maxLength={128}
        autoComplete={fresh ? 'new-password' : 'current-password'} className="pr-12" />
      <button type="button" aria-label={(visible ? 'Hide ' : 'Show ') + label.toLowerCase()}
        className="absolute right-0 bottom-0 grid h-12 w-12 place-items-center text-[var(--cl-muted)]"
        onClick={() => setVisible(!visible)}>
        {visible ? <EyeOff size={18}/> : <Eye size={18}/>}
      </button>
    </div>
    {fresh && <p className="mt-1.5 text-xs text-[var(--cl-muted)]">Min 12 characters. Use a unique passphrase.</p>}
  </div>
}
