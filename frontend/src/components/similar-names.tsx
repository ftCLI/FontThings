/**
 * The fonts that Word on Windows shows with the same name: it cuts the names at 31 characters.
 * Only a warning: they can be written all the same.
 */
export function SimilarNames(props: { names: string[]; className?: string }) {
  return (
    <div className={props.className}>
      Word on Windows shows only the first 31 characters of a name: these fonts look the same in its menu. This is only a warning: they can be written.
      <ul className="mt-1.5 max-h-24 list-disc overflow-auto pl-4 text-xs">
        {props.names.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </div>
  )
}
