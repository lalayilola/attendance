export function Card({ className = '', children, ...props }) {
  return (
    <div className={`ui-card ${className}`} {...props}>
      {children}
    </div>
  )
}

export function CardHeader({ title, subtitle, icon: Icon, actions, className = '' }) {
  return (
    <div className={`ui-card-header ${className}`}>
      <div className="flex items-center gap-2.5 min-w-0">
        {Icon && (
          <div className="w-8 h-8 rounded-control bg-primary-50 border border-primary-100 text-primary-700 flex items-center justify-center shrink-0">
            <Icon className="w-4 h-4" />
          </div>
        )}
        <div className="min-w-0">
          {title && <h3 className="ui-card-title truncate">{title}</h3>}
          {subtitle && <p className="ui-meta truncate">{subtitle}</p>}
        </div>
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </div>
  )
}

export function CardBody({ className = '', children }) {
  return <div className={`ui-card-body ${className}`}>{children}</div>
}

export function CardFooter({ className = '', children }) {
  return <div className={`ui-card-footer ${className}`}>{children}</div>
}

export function FormSection({ title, description, className = '', children }) {
  return (
    <div className={`ui-form-section ${className}`}>
      {(title || description) && (
        <div className="pb-2 border-b border-slate-200">
          {title && <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-700">{title}</h4>}
          {description && <p className="ui-meta mt-0.5">{description}</p>}
        </div>
      )}
      {children}
    </div>
  )
}
