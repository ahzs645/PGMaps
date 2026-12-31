import type { ExpressionSpecification } from '@maplibre/maplibre-gl-style-spec'

/**
 * The count written on a cluster: 999, 1.2k, 10k. MapLibre Native's own
 * `point_count_abbreviated` writes every decimal from 10,000 up ("10.443000k").
 */
export const clusterCount: ExpressionSpecification = [
  'let',
  'count',
  ['to-number', ['get', 'point_count']],
  [
    'case',
    ['<', ['var', 'count'], 1000],
    ['to-string', ['var', 'count']],
    // 9,960 reads as 10k, never 10.0k beside a 10k.
    ['<', ['var', 'count'], 10000],
    ['concat', ['to-string', ['/', ['round', ['/', ['var', 'count'], 100]], 10]], 'k'],
    ['concat', ['to-string', ['round', ['/', ['var', 'count'], 1000]]], 'k'],
  ],
]
