/** The files of `outside/`, one for each part of campus. */
import courts from './outside/courts.json'
import healthLearning from './outside/health-learning.json'
import northEast from './outside/north-east.json'
import residences from './outside/residences.json'
import researchSport from './outside/research-sport.json'
import studentServices from './outside/student-services.json'
import teaching from './outside/teaching.json'
import type { OutsideGroup } from './outside'

export const outsideGroups = [
  northEast,
  residences,
  studentServices,
  courts,
  teaching,
  researchSport,
  healthLearning,
].flatMap(({ groups }) => groups as unknown as OutsideGroup[])
export const outsideOf = (on: OutsideGroup['on']) => outsideGroups.filter((group) => group.on === on)
