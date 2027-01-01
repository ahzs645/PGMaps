import { it, expect } from 'vitest'
import { terrainRequest, buildProjectTerrain } from './projectTerrain'
import { heightAt } from '@/lib/fieldNotes/alignment'

const request = { lng: 0, lat: 0, radius: 5000, eye: 1.7, fov: 49 }
it('samples a north-up grid with the camera above the selected ground and keeps missing edges unknown', () => {
  const scene = buildProjectTerrain(request, (x, y) => (x < -0.04 ? NaN : 100 + y * 1000 + x * 100))
  expect(scene.camera.position).toEqual([0, 0, 101.7])
  expect(scene.camera.verticalFovDegrees).toBe(49)
  expect(heightAt(scene.terrain, 0, 0)).toBeCloseTo(100)
  expect(heightAt(scene.terrain, 500, 0)).toBeGreaterThan(100)
  expect(heightAt(scene.terrain, 0, 500)).toBeGreaterThan(heightAt(scene.terrain, 500, 0))
  expect(heightAt(scene.terrain, -4990, 0)).toBeNaN()
})
it('caps tile requests and refuses invalid camera parameters or missing viewpoints', () => {
  expect(terrainRequest({ ...request, radius: 90000, lat: 79 }).range.tileCount).toBeLessThanOrEqual(48)
  expect(() => terrainRequest({ ...request, eye: 0 })).toThrow()
  expect(() => terrainRequest({ ...request, fov: 180 })).toThrow()
  expect(() => terrainRequest({ ...request, lng: 179.99 })).toThrow()
  expect(() => buildProjectTerrain(request, () => NaN)).toThrow(/elevation/)
})
