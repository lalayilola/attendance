export function Button({
  variant = 'primary',
  size = 'md',
  type = 'button',
  className = '',
  children,
  ...props
}) {
  const variantClasses = {
    primary: 'ui-btn-primary',
    secondary: 'ui-btn-secondary',
    subtle: 'ui-btn-subtle',
    success: 'ui-btn-success',
    danger: 'ui-btn-danger',
    'danger-outline': 'ui-btn-danger-outline',
    ghost: 'ui-btn-ghost',
  }
  const sizeClasses = {
    sm: 'ui-btn-sm',
    md: '',
    lg: 'ui-btn-lg',
  }
  return (
    <button
      type={type}
      className={`ui-btn ${variantClasses[variant] || variantClasses.primary} ${sizeClasses[size] || ''} ${className}`}
      {...props}
    >
      {children}
    </button>
  )
}
