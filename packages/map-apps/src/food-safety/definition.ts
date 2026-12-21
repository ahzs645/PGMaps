export const foodApp = {
  id: 'food',
  tone: 'orange',
  keywords: 'restaurant dining food safety map',
  tools: [
    { id: 'food-spinner', title: 'Food spinner', summary: 'Spin to choose a place to eat', shortcut: 'food' },
    { id: 'inspections', title: 'Inspections', summary: 'Compare restaurants and review findings', preview: 'chart' },
  ],
  title: 'Food Safety',
  path: '/foodmap',
  topic: 'Around town',
  summary: 'Food inspection history and hazard ratings',
} as const
