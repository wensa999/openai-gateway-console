import { memo } from "react"

export type EdgeMotif = "mountain" | "bamboo" | "cloud" | "plum" | "lattice" | "lotus"

// Static, theme-aware linework. No filters, animation, image fetches or observers.
export const CardEdge = memo(function CardEdge({ motif = "cloud" }: { motif?: EdgeMotif }) {
  return <span className={`card-edge card-edge-${motif}`} aria-hidden="true">
    <svg viewBox="0 0 180 92" fill="none" focusable="false">
      {motif === "mountain" && <>
        <circle cx="137" cy="21" r="12" className="edge-seal" />
        <path d="M12 80 49 35 65 50 92 16 126 59 146 39 180 78v14H12Z" fill="currentColor" opacity=".1" />
        <path d="m13 81 36-46 16 15 27-34 34 43 20-20 34 39M44 62l10-13 10 10m19-22 9-13 11 20m-9-4 11 20 10 6M66 85l24-25 17 15 24-11 27 21M18 88h31m63 0h49" />
        <path d="M117 9q8-7 16 0m0 0q8-7 16 0M18 28h22m-30 6h36" opacity=".5" />
      </>}
      {motif === "bamboo" && <>
        <path d="M140 92 132 5m-16 87 8-67m23 67 12-48M132 19h5m-4 19h6m-4 20h6m-4 19h6m-20-26h5m-7 22h5M132 35l-21-15m24 31 25-23m-39 39-24-21m43 31 24-10" />
        <g fill="currentColor" stroke="none"><path d="M112 21q-21-1-31-16 22 2 31 16m0 0q-18 3-24 15 18-2 24-15m44 11q3-20 17-27-4 19-17 27m0 0q18-9 24-4-11 10-24 4M99 48Q77 46 70 31q23 4 29 17m0 0Q80 52 76 67q18-6 23-19m65 19q1-17 12-24-2 17-12 24" /></g>
      </>}
      {motif === "cloud" && <>
        <path d="M34 67h99c22 0 30-19 16-28-7-5-15-4-20 1-6-21-31-23-40-7-12-8-27-1-28 11-21-8-37 10-20 17h65c15 0 18-14 8-19-9-4-17 2-14 8m-39-6c-7 8-2 12 7 12h17M84 81h78m-58 6h38M108 16h47c13 0 17-10 10-16m-21 24h29M6 75h39m-20 6h18" />
        <path d="M133 31c8-15 27-12 30 1m-105 5c-2-13 13-22 23-14" opacity=".5" />
      </>}
      {motif === "plum" && <>
        <path d="M178 91Q124 74 104 50T55 19m69 48 21-33m-40 17-5-37m42 65 28-16M83 34l-26 9" strokeWidth="2" />
        <g className="edge-seal" fill="currentColor" stroke="none">
          {[ [56, 19], [100, 14], [145, 34], [57, 43], [169, 63] ].map(([x, y]) => <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
            <circle cy="-4" r="3.7" /><circle cx="4" cy="-1" r="3.7" /><circle cx="2.5" cy="4" r="3.7" /><circle cx="-2.5" cy="4" r="3.7" /><circle cx="-4" cy="-1" r="3.7" /><circle r="1.5" className="edge-pollen" />
          </g>)}
        </g>
        <path d="m75 60 3 4m53-53 3 4m-35 61 3 4" className="edge-seal" />
      </>}
      {motif === "lattice" && <>
        <path d="M123 90a40 40 0 1 1 48-66M123 81a31 31 0 1 1 39-54M112 17v53m-14-44h58M92 40h69m-65 14h63m-36-39v59m14-56v55m14-45v36M146 89h30V59m-24 24h18V65m-12 12h6V71" />
        <path d="M87 16q5-8 14-11m-27 47q-2-9 0-17" className="edge-seal" />
      </>}
      {motif === "lotus" && <>
        <path d="M126 76V55m0 0c-23-6-28-23-19-34 13 5 19 19 19 34Zm0 0c23-6 28-23 19-34-13 5-19 19-19 34Zm0-12c-11-11-9-25 0-34 9 9 11 23 0 34Zm-2 12c-25 1-35-11-35-23 16 0 28 6 35 23Zm4 0c25 1 35-11 35-23-16 0-28 6-35 23ZM72 79c19-13 40-15 48-2-14 12-36 14-48 2Zm0 0 37-1M113 87h49M141 77h29M49 87h29" />
        <circle cx="158" cy="13" r="3" className="edge-seal" />
      </>}
    </svg>
    <span className="edge-corner" />
  </span>
})
