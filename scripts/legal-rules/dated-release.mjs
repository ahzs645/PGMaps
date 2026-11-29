/**
 * Build a dated release from a kept release and an explicit reading of the earlier text.
 * No dates or changes are inferred here: the specification names the stored versions and every
 * rule, question, exception or piece of context that differs. No filesystem or network access.
 */
export function datedRelease(base, spec, release, versions, name = spec.base, sourceIds = new Map()) {
  const prefix = `${name} ${release.version}`
  const checkIds = (ids, rows, kind) => {
    for (const id of ids)
      if (!rows.some((row) => row.id === id)) throw Error(`${prefix}: ${id} is not a ${kind} of ${spec.base}`)
  }
  const leaveOut = new Set(release.leaveOut?.rules ?? [])
  const dropped = release.leaveOut?.exceptions ?? {}
  checkIds([...leaveOut, ...Object.keys(dropped), ...Object.keys(release.rules ?? {})], base.rules, 'rule')
  for (const [ruleId, ids] of Object.entries(dropped))
    checkIds(ids, (release.rules?.[ruleId] ?? base.rules.find((r) => r.id === ruleId)).exceptions ?? [], 'exception')

  const omittedFacts = new Set(release.leaveOut?.facts ?? [])
  const omittedParameters = new Set(release.leaveOut?.parameters ?? [])
  const omittedContext = new Set(release.leaveOut?.contextSources ?? [])
  checkIds([...omittedFacts, ...Object.keys(release.facts ?? {})], base.facts, 'fact')
  checkIds([...omittedParameters], base.parameters, 'parameter')
  checkIds([...omittedContext, ...Object.keys(release.texts)], base.sources, 'source')
  for (const [id, rule] of Object.entries(release.rules ?? {}))
    if (rule.id !== id) throw Error(`${prefix}: replacement rule ${id} changes its identifier`)
  for (const [id, fact] of Object.entries(release.facts ?? {}))
    if (fact.id !== id) throw Error(`${prefix}: replacement fact ${id} changes its identifier`)

  const additions = (rows, kept, kind) => {
    const seen = new Set(kept.map((row) => row.id))
    for (const row of rows ?? []) {
      if (seen.has(row.id)) throw Error(`${prefix}: added ${kind} ${row.id} already exists`)
      seen.add(row.id)
    }
    return rows ?? []
  }

  const sources = base.sources.map((s) => {
    const key = release.texts[s.id]
    if (!key) return s
    const v = versions.get(key)
    if (!v) throw Error(`${prefix}: no stored version ${key}`)
    const sourceId = sourceIds.get(s.url)
    if (sourceId && sourceId !== v.sourceId)
      throw Error(`${prefix}: ${key} is ${v.sourceId}, not the cited source ${sourceId}`)
    return { ...s, url: v.url, asOf: v.consolidation.date }
  })
  const rules = [...base.rules, ...additions(release.addRules, base.rules, 'rule')]
    .filter((r) => !leaveOut.has(r.id))
    .map((r) => release.rules?.[r.id] ?? r)
    .map((r) => {
      const gone = new Set(dropped[r.id] ?? [])
      let next = r
      if (gone.size) {
        next = { ...next, exceptions: (r.exceptions ?? []).filter((x) => !gone.has(x.id)) }
        if (!next.exceptions.length) delete next.exceptions
      }
      if (omittedContext.size && next.context) {
        next = { ...next, context: next.context.filter((c) => !omittedContext.has(c.source)) }
        if (!next.context.length) delete next.context
      }
      return next
    })
  // Context is a cited source too, although it can never be the legal basis of a finding.
  const used = new Set(
    rules.flatMap((r) => [
      r.source,
      ...(r.exceptions ?? []).map((x) => x.source),
      ...(r.context ?? []).map((c) => c.source),
    ]),
  )
  return {
    ...base,
    version: release.version,
    description: release.replaceDescription ? release.description : `${base.description} ${release.description}`,
    coverage: release.coverage,
    // New fixed-order releases need explicit provenance: their unchanged PDF URLs alone cannot
    // distinguish a dated release from the current one. Kept releases are not rewritten.
    ...(spec.historical ? { historical: { baseVersion: base.version } } : {}),
    sources: sources.filter((s) => used.has(s.id) || release.texts[s.id]),
    facts: [...base.facts, ...additions(release.addFacts, base.facts, 'fact')]
      .filter((f) => !omittedFacts.has(f.id))
      .map((f) => release.facts?.[f.id] ?? f),
    parameters: base.parameters.filter((p) => !omittedParameters.has(p.id)),
    rules,
  }
}
