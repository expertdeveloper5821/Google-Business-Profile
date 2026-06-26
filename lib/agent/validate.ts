export interface ContentPiece {
  title: string
  bodyText: string
  keywords: string[]
}

// Returns true iff the piece has a non-empty title, non-empty bodyText,
// and at least one keyword — the minimum bar to schedule for publication.
export function isReadyToSchedule(piece: ContentPiece): boolean {
  return (
    piece.title.trim() !== "" &&
    piece.bodyText.trim() !== "" &&
    piece.keywords.length >= 1
  )
}
