export function TableContainer({ className = '', children }) {
  return <div className={`ui-table-wrap ${className}`}>{children}</div>
}

export function Table({ className = '', children }) {
  return <table className={`ui-table ${className}`}>{children}</table>
}

export function TableHead({ children }) {
  return <thead>{children}</thead>
}

export function TableBody({ children }) {
  return <tbody>{children}</tbody>
}

export function TableRow({ className = '', children, ...props }) {
  return (
    <tr className={className} {...props}>
      {children}
    </tr>
  )
}

export function TableHeaderCell({ className = '', children, ...props }) {
  return (
    <th className={className} {...props}>
      {children}
    </th>
  )
}

export function TableCell({ className = '', children, ...props }) {
  return (
    <td className={className} {...props}>
      {children}
    </td>
  )
}
