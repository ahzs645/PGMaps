/**
 * The pack reader reaches into the PGMaps web app's source (`../../src`, resolved by
 * `metro.config.js` for the bundle and by `tsconfig.json`'s `@/*` path for TypeScript and Vitest).
 *
 * The field-review rules are the road designer's own: the check kinds and labels, how a returned
 * point names its issue and check (`namedCheck`), and the station candidates along an issued line
 * (`stationCandidates`). The phone reads the pack with the designer's KML reader (`parseKml`) and
 * never keeps a copy of either rule.
 *
 * Only the separately loaded forestry editor needs the road engine to fit and issue a new road.
 */
export {
  fieldPlacemarkId,
  FIELD_CHECK_KINDS,
  FIELD_PACK_TICK_M,
  FIELD_REVIEW_LIMITS,
  FIELD_MATCH_RADIUS_M,
  namedCheck,
  stationCandidates,
  issuedPositionAt,
  type FieldCheck,
  type FieldCheckKind,
  type FieldIssue,
  type StationCandidate,
} from '@/pages/dev-forestry-roads/fieldReviewRules'
export { parseKml, kmzDocument, KML_ATTRIBUTE_LIMITS } from '@/pages/dev-forestry-roads/surveyInterchange'
