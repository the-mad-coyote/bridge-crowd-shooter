// v1.1.5: the former 1391-line src/enemies.js monolith, split into focused
// modules (all <250 lines). This barrel keeps the public surface identical
// for main.js: `import { EnemyManager, BarrelManager } from './enemies/index.js'`.
export { EnemyManager } from './enemyHordes.js';
export { BarrelManager } from './barrels.js';