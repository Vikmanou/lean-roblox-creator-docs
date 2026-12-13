/-!
# R6: Marketplace category policy as a deontic catalog

`marketplace/marketplace-policy.md`, section *Miscategorization*: each rule says which categories an
item with a feature must, may or must not be in (quotes `policy.*` in spec/facts.json are checked
to occur there). The items are the page's own examples, with the features their descriptions
give them (a reading, recorded here).
-/
namespace CreatorDocs.Models.Policy

inductive Feature where
  | completeHair | partialHair | facialHair | aboveNeckNonHair | notAboveNeck | shoulderOnly
  | top | bottom | hat | hatWithHair | facialAnatomy
  deriving DecidableEq, Repr

inductive Category where
  | hair | hat | face | shoulder | tops | bottoms | other
  deriving DecidableEq, Repr

def Category.all : List Category := [.hair, .hat, .face, .shoulder, .tops, .bottoms, .other]

/-- `Category.all` contains every category. -/
theorem Category.mem_all (c : Category) : c ∈ Category.all := by cases c <;> decide

inductive Modality where
  | must | may | mustNot
  deriving DecidableEq, Repr

structure Norm where
  feature : Feature
  modality : Modality
  cats : List Category

/-- The catalog, one norm per sentence of the section (quote ids in comments). -/
def catalog : List Norm := [
  ⟨.completeHair, .must, [.hair]⟩,                 -- policy.completeHair
  ⟨.partialHair, .may, [.hat, .face, .hair]⟩,      -- policy.partialHair
  ⟨.facialHair, .must, [.face]⟩,                   -- policy.facialHair
  ⟨.aboveNeckNonHair, .must, [.hat, .face]⟩,       -- policy.aboveNeck
  ⟨.notAboveNeck, .mustNot, [.hat, .face]⟩,        -- policy.notAboveNeck
  ⟨.shoulderOnly, .may, [.shoulder]⟩,              -- policy.shoulder
  ⟨.top, .must, [.tops]⟩,                          -- policy.tops
  ⟨.bottom, .must, [.bottoms]⟩,                    -- policy.bottoms
  ⟨.hat, .must, [.hat]⟩,                           -- policy.hat
  ⟨.hatWithHair, .may, [.hat, .hair]⟩,             -- policy.hatHair
  ⟨.facialAnatomy, .must, [.face]⟩ ]               -- policy.facialAnatomy

/-- The page's examples. -/
inductive Item where
  | baseballCap | beanieWithHair | mohawkWithHeadphones | bangs | fullHairstyle | mustache
  | eyeshadow | shoulderPet | tShirt | shorts
  deriving DecidableEq, Repr

def Item.features : Item → List Feature
  | .baseballCap => [.hat, .aboveNeckNonHair]
  | .beanieWithHair => [.hat, .aboveNeckNonHair, .hatWithHair]
  | .mohawkWithHeadphones => [.hatWithHair, .aboveNeckNonHair]
  | .bangs => [.partialHair]
  | .fullHairstyle => [.completeHair]
  | .mustache => [.facialHair, .facialAnatomy]
  | .eyeshadow => [.facialAnatomy]
  | .shoulderPet => [.shoulderOnly, .notAboveNeck]
  | .tShirt => [.top, .notAboveNeck]
  | .shorts => [.bottom, .notAboveNeck]

def records : List Item :=
  [.baseballCap, .beanieWithHair, .mohawkWithHeadphones, .bangs, .fullHairstyle, .mustache,
   .eyeshadow, .shoulderPet, .tShirt, .shorts]

/-- `records` contains every item. -/
theorem Item.mem_records (i : Item) : i ∈ records := by cases i <;> decide

def all : List Item := records

/-- The norms that apply to an item. -/
def Item.norms (i : Item) : List Norm := catalog.filter fun n => i.features.contains n.feature

/-- The categories an item may be in: every `must` holds and no `mustNot` is broken. -/
def Item.allowed (i : Item) : List Category :=
  Category.all.filter fun c => i.norms.all fun n =>
    match n.modality with
    | .must => n.cats.contains c
    | .mustNot => !n.cats.contains c
    | .may => true

end CreatorDocs.Models.Policy
