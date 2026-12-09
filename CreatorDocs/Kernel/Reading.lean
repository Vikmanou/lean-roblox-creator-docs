/-!
# Readings (recorded, never proved)

A reading is a judgement about the text made by a person or a model (for example, classifying
a sentence's numeric mention by subject when the pattern is ambiguous). Readings are stored and
published separately from proved faults and are never counted as proved (MILESTONE.md §0, D11).
-/
namespace CreatorDocs

inductive ReadingSource where
  | human (who : String)
  | model (name : String)
  deriving DecidableEq, Repr

structure Reading where
  subject : String
  claim   : String
  source  : ReadingSource
  deriving DecidableEq, Repr

end CreatorDocs
