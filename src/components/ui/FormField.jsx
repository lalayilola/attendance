export function FormField({ label, htmlFor, hint, error, required = false, className = '', children }) {
  return (
    <div className={className}>
      {label && (
        <label htmlFor={htmlFor} className="ui-label">
          {label}
          {required && <span className="text-rose-600 ml-0.5">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1 text-xs font-medium text-rose-600">{error}</p>
      ) : hint ? (
        <p className="mt-1 ui-meta">{hint}</p>
      ) : null}
    </div>
  )
}

export function Input({ size = 'md', className = '', ...props }) {
  const sizeClass = size === 'sm' ? 'ui-input-sm' : ''
  return <input className={`ui-input ${sizeClass} ${className}`} {...props} />
}

export function Select({ size = 'md', className = '', children, ...props }) {
  const sizeClass = size === 'sm' ? 'ui-select-sm' : ''
  return (
    <select className={`ui-select ${sizeClass} ${className}`} {...props}>
      {children}
    </select>
  )
}

export function Textarea({ className = '', ...props }) {
  return <textarea className={`ui-textarea ${className}`} {...props} />
}
