import { useState, useMemo, useCallback } from 'react'
import { sampleWheel } from '@/lib/mapApps/wheel'
import { countViolationsInPeriod } from '../roulette'
import { haversineKm } from '@/lib/geo'
import { getHazardRating } from '../hazard'
import {
  DINING_CATEGORIES,
  ROULETTE_CATEGORIES,
  diningCategory,
  selectDiningRestaurants,
  type RouletteCategory,
} from '../dining'
import type { Restaurant, HazardRating, SourceLocation, SpinnerMode, RouletteRestaurant } from '../types'

// Calculate distance in km between source and restaurant
function calculateDistance(source: SourceLocation, restaurant: Restaurant): number | null {
  if (!source || !restaurant.latitude || !restaurant.longitude) return null
  return haversineKm(source.lat, source.lng, restaurant.latitude, restaurant.longitude)
}

export function useRouletteState(allRestaurants: Restaurant[]) {
  // The optional distance/safety filters never bypass dining eligibility.
  const [useFilters, setUseFilters] = useState(false)
  const [selectedCategories, setSelectedCategories] = useState<RouletteCategory[]>([...DINING_CATEGORIES])
  const categoryCounts = useMemo(() => {
    const counts = Object.fromEntries(ROULETTE_CATEGORIES.map((category) => [category, 0])) as Record<
      RouletteCategory,
      number
    >
    allRestaurants.forEach((restaurant) => {
      const category = diningCategory(restaurant)
      if (category) counts[category] += 1
    })
    return counts
  }, [allRestaurants])

  // Location state
  const [sourceLocation, setSourceLocation] = useState<SourceLocation | null>(null)
  const [locationMode, setLocationMode] = useState<'none' | 'geolocation' | 'manual'>('none')
  const [maxDistance, setMaxDistance] = useState(5)

  // Violation filter state
  const [violationTimePeriod, setViolationTimePeriod] = useState(12)
  const [maxViolations, setMaxViolations] = useState<number | null>(null)

  // Hazard exclusion state
  const [excludedHazardRatings, setExcludedHazardRatings] = useState<HazardRating[]>([])

  // UI state
  const [isSpinning, setIsSpinning] = useState(false)
  const [winner, setWinner] = useState<RouletteRestaurant | null>(null)
  const [winnerIndex, setWinnerIndex] = useState<number | null>(null)
  const [hasSpun, setHasSpun] = useState(false)
  const [spinnerMode, setSpinnerMode] = useState<SpinnerMode>('wheel')

  // Wheel display state
  const [wheelSize, setWheelSize] = useState(65)
  const [wheelRestaurants, setWheelRestaurants] = useState<RouletteRestaurant[]>([])

  // Computed: filtered restaurants for roulette
  const eligibleRestaurants = useMemo<RouletteRestaurant[]>(() => {
    const selectedRestaurants = selectDiningRestaurants(allRestaurants, selectedCategories)
    if (!useFilters) {
      return selectedRestaurants.map((r) => ({
        ...r,
        distanceKm: null,
        rouletteViolationCount: countViolationsInPeriod(r, 12),
      }))
    }

    return selectedRestaurants
      .filter((r) => {
        if (sourceLocation && (!r.latitude || !r.longitude)) return false

        if (sourceLocation && maxDistance > 0) {
          const distance = calculateDistance(sourceLocation, r)
          if (distance === null || distance > maxDistance) return false
        }

        const rating = getHazardRating(r)
        if (excludedHazardRatings.includes(rating)) return false

        if (maxViolations !== null) {
          const violations = countViolationsInPeriod(r, violationTimePeriod)
          if (violations > maxViolations) return false
        }

        return true
      })
      .map((r) => {
        const distance = sourceLocation ? calculateDistance(sourceLocation, r) : null
        const violationCount = countViolationsInPeriod(r, violationTimePeriod)
        return {
          ...r,
          distanceKm: distance,
          rouletteViolationCount: violationCount,
        }
      })
  }, [
    allRestaurants,
    selectedCategories,
    useFilters,
    sourceLocation,
    maxDistance,
    excludedHazardRatings,
    maxViolations,
    violationTimePeriod,
  ])

  const toggleCategory = useCallback((category: RouletteCategory) => {
    setSelectedCategories((previous) =>
      previous.includes(category) ? previous.filter((value) => value !== category) : [...previous, category],
    )
  }, [])

  const setSourceFromGeolocation = useCallback((position: SourceLocation) => {
    if (position) {
      setSourceLocation(position)
      setLocationMode('geolocation')
    }
  }, [])

  const setSourceFromMap = useCallback((lngLat: SourceLocation) => {
    setSourceLocation({ lat: lngLat.lat, lng: lngLat.lng })
    setLocationMode('manual')
  }, [])

  const clearSourceLocation = useCallback(() => {
    setSourceLocation(null)
    setLocationMode('none')
  }, [])

  const toggleHazardExclusion = useCallback((rating: HazardRating) => {
    setExcludedHazardRatings((prev) => {
      const index = prev.indexOf(rating)
      if (index === -1) {
        return [...prev, rating]
      } else {
        return prev.filter((r) => r !== rating)
      }
    })
  }, [])

  const shuffleWheel = useCallback(() => {
    const eligible = eligibleRestaurants
    if (eligible.length === 0) {
      setWheelRestaurants([])
      return
    }

    setWheelRestaurants(sampleWheel(eligible, wheelSize))
  }, [eligibleRestaurants, wheelSize])

  const spin = useCallback(() => {
    setIsSpinning(true)
    setHasSpun(true)

    if (spinnerMode === 'slot') {
      if (eligibleRestaurants.length === 0) return null
      const idx = Math.floor(Math.random() * eligibleRestaurants.length)
      setWinnerIndex(idx)
      setWinner(eligibleRestaurants[idx])
      return eligibleRestaurants[idx]
    } else {
      if (wheelRestaurants.length === 0) return null
      const idx = Math.floor(Math.random() * wheelRestaurants.length)
      setWinnerIndex(idx)
      setWinner(wheelRestaurants[idx])
      return wheelRestaurants[idx]
    }
  }, [spinnerMode, eligibleRestaurants, wheelRestaurants])

  const startSpinning = useCallback(() => {
    setIsSpinning(true)
    setHasSpun(true)
  }, [])

  const completeSpinningWithWinner = useCallback((winnerRestaurant: RouletteRestaurant) => {
    setWinner(winnerRestaurant)
    setIsSpinning(false)
  }, [])

  const completeSpinning = useCallback(() => {
    setIsSpinning(false)
  }, [])

  const resetSpin = useCallback(() => {
    setWinner(null)
    setWinnerIndex(null)
    setHasSpun(false)
    setIsSpinning(false)
  }, [])

  const resetFilters = useCallback(() => {
    setUseFilters(false)
    setSelectedCategories([...DINING_CATEGORIES])
    setSourceLocation(null)
    setLocationMode('none')
    setMaxDistance(5)
    setViolationTimePeriod(12)
    setMaxViolations(null)
    setExcludedHazardRatings([])
    setWinner(null)
    setWinnerIndex(null)
    setHasSpun(false)
    setIsSpinning(false)
    setWheelSize(65)
    setWheelRestaurants([])
  }, [])

  const categoriesChanged =
    selectedCategories.length !== DINING_CATEGORIES.length ||
    DINING_CATEGORIES.some((category) => !selectedCategories.includes(category))
  const activeFilterCount = [
    categoriesChanged,
    useFilters && sourceLocation !== null,
    useFilters && maxViolations !== null,
    useFilters && excludedHazardRatings.length > 0,
  ].filter(Boolean).length

  return {
    activeFilterCount,
    selectedCategories,
    setSelectedCategories,
    toggleCategory,
    categoryCounts,
    useFilters,
    setUseFilters,
    sourceLocation,
    locationMode,
    maxDistance,
    setMaxDistance,
    violationTimePeriod,
    setViolationTimePeriod,
    maxViolations,
    setMaxViolations,
    excludedHazardRatings,
    isSpinning,
    winner,
    winnerIndex,
    hasSpun,
    spinnerMode,
    setSpinnerMode,
    wheelSize,
    setWheelSize,
    wheelRestaurants,
    eligibleRestaurants,
    setSourceFromGeolocation,
    setSourceFromMap,
    clearSourceLocation,
    toggleHazardExclusion,
    shuffleWheel,
    spin,
    startSpinning,
    completeSpinning,
    completeSpinningWithWinner,
    resetSpin,
    resetFilters,
  }
}
