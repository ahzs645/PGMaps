/**
 * The VIA report's picture sizes and shapes and the pages they print on, in Save & export beside the report's other
 * options: the package recipe's layout options (`layoutOptionFields`), each shown only while the recipe prints a part
 * it changes, at the recipe's own value. A change is the recipe's, made as a change to its parts is: an own recipe in
 * place, a shipped one as the person's own copy first, chosen in the same step (`editRecipeOption`). The settings live
 * in that recipe in this browser, never in the scene or a project file.
 */
import { CheckboxField, NullableNumberField, SelectField } from '@/components/ui/form-field'

import { useOwnRecipeEdits } from './userRecipeStore'
import { editRecipeOption } from './viaReport/recipeContents'
import type { ReportRecipe } from './viaReport/recipes'
import { layoutOptionFields } from './viaReport/userRecipes'

export function ReportLayoutOptions({
  recipe,
  recipes,
  onChoose,
}: {
  /** The package's recipe. */
  recipe: ReportRecipe
  /** Every recipe, shipped and own: the ids and names a copy must not take. */
  recipes: readonly ReportRecipe[]
  /** Chooses the package's recipe (its own copy, after the first change to a shipped one). */
  onChoose: (id: string) => void
}) {
  const edits = useOwnRecipeEdits()
  const fields = layoutOptionFields(recipe.parts)
  if (!fields.length) return null
  const taken = { ids: new Set(recipes.map((entry) => entry.id)), names: new Set(recipes.map((entry) => entry.name)) }
  const set = (key: (typeof fields)[number]['key'], value: unknown) => {
    const next = editRecipeOption(recipe, key, value as never, taken)
    if (!next) return
    edits.put(next.recipe)
    if (next.copied) onChoose(next.recipe.id)
  }
  return (
    <fieldset className="grid min-w-0 gap-1.5" data-testid="via-report-layout">
      <legend className="mb-1 text-2xs font-semibold uppercase tracking-wide text-muted-foreground">
        Pictures and pages
      </legend>
      {fields.map((field) => {
        const value = recipe.options?.[field.key]
        if (field.kind === 'flag')
          return (
            <CheckboxField
              key={field.key}
              label={field.label}
              checked={typeof value === 'boolean' ? value : field.whenAbsent}
              onCheckedChange={(on) => set(field.key, on === field.whenAbsent ? undefined : on)}
            />
          )
        if (field.kind === 'choice')
          return (
            <SelectField
              key={field.key}
              label={field.label}
              value={typeof value === 'string' ? value : field.whenAbsent}
              onChange={(event) =>
                set(field.key, event.target.value === field.whenAbsent ? undefined : event.target.value)
              }
            >
              {field.choices.map((choice) => (
                <option key={choice.value} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </SelectField>
          )
        return (
          <NullableNumberField
            key={field.key}
            label={field.label}
            description={field.hint}
            min={field.min}
            max={field.max}
            step={field.step}
            value={typeof value === 'number' ? value : null}
            updateOn="commit"
            onValueChange={(next) => set(field.key, next ?? undefined)}
          />
        )
      })}
      <p className="text-2xs text-muted-foreground">
        {recipe.own
          ? `Kept in your recipe, ${recipe.name}, in this browser.`
          : 'A change makes your own copy of this recipe and uses it; Reset under Contents goes back.'}
      </p>
    </fieldset>
  )
}
