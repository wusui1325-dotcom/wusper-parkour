// Deterministic PRNG (Mulberry32) & Seeded Subway Track Chunk Generator
// Guarantees all players in a multiplayer match run the exact same trains, ramps, barriers & coins.

window.ParkourTrackGen = (function () {
  function createRNG(seed) {
    let a = (seed >>> 0) || 1337;
    return function next() {
      a |= 0;
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function pick(rng, arr) {
    return arr[Math.floor(rng() * arr.length)];
  }

  // Generate one 36-meter track chunk at world distance zStart (positive forward distance)
  // Always guarantees at least one navigable path so tracks are 100% fair and playable.
  function generateChunk(rng, chunkIndex, zStart) {
    const items = []; // { type, lane (-1,0,1), z, length, variant, moving, speed }
    const coins = []; // { lane, z, y }
    const powerups = []; // { type, lane, z, y }

    // First 2 chunks are a gentle sunny warm-up with welcome coins
    if (chunkIndex < 2) {
      const coinLane = chunkIndex === 0 ? 0 : (rng() < 0.5 ? -1 : 1);
      for (let i = 0; i < 6; i++) {
        coins.push({ lane: coinLane, z: zStart + 8 + i * 3.5, y: 1.0 });
      }
      if (chunkIndex === 1) {
        items.push({ type: 'barrier_low', lane: 0, z: zStart + 24 });
        // Jump arc coins over the low barrier
        for (let i = -2; i <= 2; i++) {
          coins.push({
            lane: 0,
            z: zStart + 24 + i * 2.2,
            y: 1.0 + (2.2 - Math.abs(i) * 0.75),
          });
        }
      }
      return { items, coins, powerups };
    }

    const difficulty = Math.min(1, chunkIndex / 35);
    const pattern = Math.floor(rng() * 6);
    const lanes = [-1, 0, 1];

    if (pattern === 0) {
      // Classic Train + Ramp Combo (climb onto train roof for coins!)
      const trainLane = pick(rng, lanes);
      const otherLanes = lanes.filter((l) => l !== trainLane);
      const barrierLane = pick(rng, otherLanes);
      const variant = rng() < 0.5 ? 'red' : 'blue';

      items.push({ type: 'ramp', lane: trainLane, z: zStart + 4 });
      items.push({ type: 'train', lane: trainLane, z: zStart + 18, length: 18, variant, moving: false });
      items.push({ type: rng() < 0.5 ? 'barrier_low' : 'barrier_high', lane: barrierLane, z: zStart + 16 });

      // Roof coin trail
      for (let i = 0; i < 5; i++) {
        coins.push({ lane: trainLane, z: zStart + 11 + i * 3.2, y: 4.15 });
      }
      // Side lane coins
      const openLane = otherLanes.find((l) => l !== barrierLane);
      for (let i = 0; i < 5; i++) {
        coins.push({ lane: openLane, z: zStart + 8 + i * 4, y: 1.0 });
      }
    } else if (pattern === 1) {
      // Dual Trains with 1 Open Express Lane + Barrier
      const openLane = pick(rng, lanes);
      const blocked = lanes.filter((l) => l !== openLane);
      blocked.forEach((l, idx) => {
        const moving = idx === 0 && rng() < 0.35 + difficulty * 0.35;
        items.push({
          type: 'train',
          lane: l,
          z: zStart + 16 + idx * 4,
          length: 16,
          variant: idx === 0 ? 'blue' : 'red',
          moving,
          speed: moving ? 14 + difficulty * 8 : 0,
        });
      });
      if (rng() < 0.65) {
        items.push({ type: 'barrier_high', lane: openLane, z: zStart + 18 });
      }
      for (let i = 0; i < 6; i++) {
        coins.push({ lane: openLane, z: zStart + 6 + i * 4, y: 1.0 });
      }
    } else if (pattern === 2) {
      // Hurdle Slalom (Low + High barriers across lanes)
      const order = [...lanes].sort(() => rng() - 0.5);
      items.push({ type: 'barrier_low', lane: order[0], z: zStart + 9 });
      items.push({ type: 'barrier_high', lane: order[1], z: zStart + 19 });
      items.push({ type: 'barrier_low', lane: order[2], z: zStart + 28 });

      // Jump arc on first barrier
      for (let i = -2; i <= 2; i++) {
        coins.push({ lane: order[0], z: zStart + 9 + i * 2.0, y: 1.1 + (2.0 - Math.abs(i) * 0.7) });
      }
      // Ground coins under high barrier
      for (let i = 0; i < 4; i++) {
        coins.push({ lane: order[1], z: zStart + 15 + i * 2.5, y: 0.9 });
      }
    } else if (pattern === 3) {
      // Double-Deck Train Roof Hop (two trains in sequence with ramp)
      const laneA = pick(rng, lanes);
      const laneB = laneA === 0 ? (rng() < 0.5 ? -1 : 1) : 0;
      items.push({ type: 'ramp', lane: laneA, z: zStart + 3 });
      items.push({ type: 'train', lane: laneA, z: zStart + 15, length: 14, variant: 'red', moving: false });
      items.push({ type: 'train', lane: laneB, z: zStart + 26, length: 14, variant: 'blue', moving: false });

      for (let i = 0; i < 4; i++) {
        coins.push({ lane: laneA, z: zStart + 10 + i * 3, y: 4.15 });
      }
      for (let i = 0; i < 4; i++) {
        coins.push({ lane: laneB, z: zStart + 22 + i * 3, y: 4.15 });
      }
    } else if (pattern === 4) {
      // Oncoming Express Train + Tall Barrier + Safe Lane
      const trainLane = pick(rng, lanes);
      const rest = lanes.filter((l) => l !== trainLane);
      const barrierLane = rest[0];
      const safeLane = rest[1];

      items.push({
        type: 'train',
        lane: trainLane,
        z: zStart + 20,
        length: 16,
        variant: 'blue',
        moving: true,
        speed: 16 + difficulty * 9,
      });
      items.push({ type: 'barrier_tall', lane: barrierLane, z: zStart + 16 });
      items.push({ type: 'barrier_low', lane: safeLane, z: zStart + 25 });
      for (let i = 0; i < 6; i++) {
        coins.push({ lane: safeLane, z: zStart + 6 + i * 3.5, y: 1.0 });
      }
    } else {
      // Station Archway + Triple Coin Wave
      const trainLane = pick(rng, lanes);
      items.push({ type: 'train', lane: trainLane, z: zStart + 18, length: 16, variant: 'red', moving: false });
      const others = lanes.filter((l) => l !== trainLane);
      items.push({ type: 'barrier_high', lane: others[0], z: zStart + 14 });
      items.push({ type: 'barrier_low', lane: others[1], z: zStart + 24 });
      for (let i = 0; i < 6; i++) {
        const waveLane = i < 3 ? others[0] : others[1];
        coins.push({ lane: waveLane, z: zStart + 7 + i * 3.6, y: 1.0 });
      }
    }

    // Power-up spawn (~28% chance per chunk)
    if (chunkIndex >= 2 && rng() < 0.28) {
      const types = ['jetpack', 'magnet', 'sneakers', 'multiplier'];
      const pType = pick(rng, types);
      const pLane = pick(rng, lanes);
      // Place either on roof if there's a stationary train on that lane, else on ground
      const hasTrain = items.some((it) => it.type === 'train' && it.lane === pLane && !it.moving);
      powerups.push({
        type: pType,
        lane: pLane,
        z: zStart + 18,
        y: hasTrain ? 4.3 : 1.35,
      });
    }

    return { items, coins, powerups };
  }

  return { createRNG, generateChunk };
})();
