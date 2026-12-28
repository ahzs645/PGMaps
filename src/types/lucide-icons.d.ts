/** One Lucide icon with its shapes, for drawing the page's own icons on a canvas. The package types only its index. */
declare module 'lucide-react/dist/esm/createLucideIcon.js' {
  export { createLucideIcon as default } from 'lucide-react'
}
declare module 'lucide-react/dist/esm/icons/*.js' {
  import type { IconNode, LucideIcon } from 'lucide-react'
  export const __iconNode: IconNode
  const icon: LucideIcon
  export default icon
}
