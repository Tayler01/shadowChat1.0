import { AlertCircle, ChevronDown } from 'lucide-react'
import { cn } from '../../../lib/utils'

export type CreatorDetailsProps = {
  title: string
  categoryId: string
  description: string
  tagsText: string
  categories: Array<{ id: string; title: string }>
  showMissing: boolean
  moreOpen: boolean
  onTitle: (value: string) => void
  onCategory: (value: string) => void
  onDescription: (value: string) => void
  onTags: (value: string) => void
  onToggleMore: () => void
}

export function CreatorDetails({
  title,
  categoryId,
  description,
  tagsText,
  categories,
  showMissing,
  moreOpen,
  onTitle,
  onCategory,
  onDescription,
  onTags,
  onToggleMore,
}: CreatorDetailsProps) {
  const categoryKnown = !categoryId || categories.some(category => category.id === categoryId)
  const titleMissing = showMissing && !title.trim()
  const categoryMissing = showMissing && !categoryId

  return (
    <section className="space-y-4" aria-label="Pin details" data-testid="create-pin-details">
      <div>
        <label className="cp-field">
          <span className="cp-field__label"><span>Title</span><span className="cp-field__meta">{title.length}/80</span></span>
          <input
            value={title}
            maxLength={80}
            onChange={event => onTitle(event.target.value)}
            className="obsidian-input cp-input"
            placeholder="What is this Pin?"
            enterKeyHint="done"
            aria-required="true"
            aria-invalid={titleMissing ? true : undefined}
            aria-describedby={titleMissing ? 'create-pin-title-error' : undefined}
          />
        </label>
        {titleMissing && (
          <p id="create-pin-title-error" className="cp-field__error">
            <AlertCircle className="h-4 w-4" aria-hidden="true" /> Give this Pin a title
          </p>
        )}
      </div>

      <div>
        <label className="cp-field">
          <span className="cp-field__label">Category</span>
          <span className="cp-select">
            <select
              value={categoryId}
              onChange={event => onCategory(event.target.value)}
              className="obsidian-input cp-input"
              data-empty={!categoryId}
              aria-required="true"
              aria-invalid={categoryMissing ? true : undefined}
              aria-describedby={categoryMissing ? 'create-pin-category-error' : undefined}
            >
              <option value="">Choose a category</option>
              {/* Keeps a prefilled category selected while the list is loading. */}
              {!categoryKnown && <option value={categoryId}>Selected category</option>}
              {categories.map(category => <option key={category.id} value={category.id}>{category.title}</option>)}
            </select>
            <ChevronDown className="cp-select__chevron" aria-hidden="true" />
          </span>
        </label>
        {categoryMissing && (
          <p id="create-pin-category-error" className="cp-field__error">
            <AlertCircle className="h-4 w-4" aria-hidden="true" /> Pick the category this Pin belongs in
          </p>
        )}
      </div>

      <div>
        <button type="button" className="cp-link -ml-2" onClick={onToggleMore} aria-expanded={moreOpen} aria-controls="create-pin-more">
          <ChevronDown className={cn('h-4 w-4', moreOpen && 'rotate-180')} aria-hidden="true" />
          {moreOpen ? 'Hide description and tags' : 'Add a description or tags'}
        </button>
        <div id="create-pin-more" hidden={!moreOpen} className="mt-2 space-y-4">
          <label className="cp-field">
            <span className="cp-field__label"><span>Description <span className="cp-field__meta">optional</span></span><span className="cp-field__meta">{description.length}/500</span></span>
            <textarea
              value={description}
              maxLength={500}
              onChange={event => onDescription(event.target.value)}
              className="obsidian-input cp-input"
              placeholder="Add context, credits, or the story behind it"
            />
          </label>
          <label className="cp-field">
            <span className="cp-field__label"><span>Tags <span className="cp-field__meta">optional</span></span></span>
            <input
              value={tagsText}
              onChange={event => onTags(event.target.value)}
              className="obsidian-input cp-input"
              placeholder="folklore, travel, behind-the-scenes"
              autoCapitalize="none"
            />
            <span className="cp-field__help">Up to 8 tags, separated by commas.</span>
          </label>
        </div>
      </div>
    </section>
  )
}
