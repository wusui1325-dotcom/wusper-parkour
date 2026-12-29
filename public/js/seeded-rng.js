// Wusper Parkour - Deterministic Seeded Subway Track Generator (v2)
// Guarantees seamless ramp-to-train geometry (zero gap!), zero overlapping impossible walls,
// and authentic Subway Surfers roof-hopping, slalom, and express train patterns.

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

  // Every chunk is 44 meters long so patterns have generous breathing room and never collide across chunk boundaries.
  const CHUNK_LEN = 44;

  // Helper: place a seamless ramp directly connected to the front of a stationary train.
  // Ramp length = 8m -> spans [rampZ - 4, rampZ + 4]
  // Train length = trainLen -> front at rampZ + 4, so center = rampZ + 4 + trainLen / 2
  function addRampAndTrain(items, coins, lane, rampZ, trainLen, variant) {
    const trainCenterZ = rampZ + 4 + trainLen / 2;
    items.push({ type: 'ramp', lane, z: rampZ, length: 8 });
    items.push({ type: 'train', lane, z: trainCenterZ, length: trainLen, variant, moving: false });

    // Coins climbing the ramp + running across the roof
    for (let i = 0; i < 3; i++) {
      const frac = (i + 1) / 3.5;
      coins.push({ lane, z: rampZ - 2.5 + i * 2.4, y: 0.9 + frac * 2.8 });
    }
    const roofStart = rampZ + 6;
    const roofCount = Math.floor((trainLen - 3) / 3.2);
    for (let i = 0; i < roofCount; i++) {
      coins.push({ lane, z: roofStart + i * 3.2, y: 4.35 });
    }
  }

  function generateChunk(rng, chunkIndex, zStart) {
    const items = [];
    const coins = [];
    const powerups = [];
    const lanes = [-1, 0, 1];

    // Chunk 0: sunny warm-up straightaway with welcome coins + 1 gentle low hurdle
    if (chunkIndex === 0) {
      for (let i = 0; i < 6; i++) {
        coins.push({ lane: 0, z: zStart + 6 + i * 3.2, y: 1.0 });
      }
      items.push({ type: 'barrier_low', lane: 0, z: zStart + 32 });
      for (let i = -2; i <= 2; i++) {
        coins.push({
          lane: 0,
          z: zStart + 32 + i * 2.1,
          y: 1.0 + (2.3 - Math.abs(i) * 0.72),
        });
      }
      return { items, coins, powerups, length: CHUNK_LEN };
    }

    // Chunk 1: showcase ramp -> train roof right away!
    if (chunkIndex === 1) {
      addRampAndTrain(items, coins, 0, zStart + 8, 18, 'red');
      items.push({ type: 'barrier_high', lane: -1, z: zStart + 20 });
      for (let i = 0; i < 5; i++) {
        coins.push({ lane: 1, z: zStart + 10 + i * 3.6, y: 1.0 });
      }
      return { items, coins, powerups, length: CHUNK_LEN };
    }

    const difficulty = Math.min(1, chunkIndex / 28);
    const pattern = Math.floor(rng() * 7);

    if (pattern === 0) {
      // Pattern 0: Classic Ramp -> Roof Express + Side Slalom
      const trainLane = pick(rng, lanes);
      const others = lanes.filter((l) => l !== trainLane);
      const variant = rng() < 0.5 ? 'red' : 'blue';

      addRampAndTrain(items, coins, trainLane, zStart + 8, 18, variant);
      items.push({ type: 'barrier_low', lane: others[0], z: zStart + 18 });
      items.push({ type: 'barrier_high', lane: others[1], z: zStart + 28 });

      for (let i = 0; i < 5; i++) {
        coins.push({ lane: others[1], z: zStart + 8 + i * 3.5, y: 1.0 });
      }
    } else if (pattern === 1) {
      // Pattern 1: Adjacent Roof-to-Roof Parkour Hop!
      const laneA = rng() < 0.5 ? -1 : 1;
      const laneB = 0;
      addRampAndTrain(items, coins, laneA, zStart + 6, 14, 'red');
      // Second train overlaps slightly in Z so player can side-jump from roof A to roof B!
      items.push({ type: 'train', lane: laneB, z: zStart + 30, length: 16, variant: 'blue', moving: false });
      for (let i = 0; i < 4; i++) {
        coins.push({ lane: laneB, z: zStart + 24 + i * 3.4, y: 4.35 });
      }
      // Safe ground lane on the opposite side
      const safeLane = -laneA;
      items.push({ type: 'barrier_low', lane: safeLane, z: zStart + 24 });
      for (let i = 0; i < 5; i++) {
        coins.push({ lane: safeLane, z: zStart + 8 + i * 3.0, y: 1.0 });
      }
    } else if (pattern === 2) {
      // Pattern 2: Twin Stationary Trains + Center Express Corridor
      const openLane = pick(rng, lanes);
      const blocked = lanes.filter((l) => l !== openLane);
      items.push({ type: 'train', lane: blocked[0], z: zStart + 22, length: 18, variant: 'red', moving: false });
      items.push({ type: 'train', lane: blocked[1], z: zStart + 24, length: 18, variant: 'blue', moving: false });
      // Hurdle inside open lane (always jumpable or rollable)
      items.push({ type: rng() < 0.5 ? 'barrier_low' : 'barrier_high', lane: openLane, z: zStart + 22 });
      for (let i = 0; i < 7; i++) {
        coins.push({ lane: openLane, z: zStart + 8 + i * 3.8, y: 1.0 });
      }
    } else if (pattern === 3) {
      // Pattern 3: Oncoming Moving Express Train + Guaranteed Safe Lane
      const trainLane = pick(rng, lanes);
      const others = lanes.filter((l) => l !== trainLane);
      const safeLane = others[0];
      const hurdleLane = others[1];

      items.push({
        type: 'train',
        lane: trainLane,
        z: zStart + 34,
        length: 16,
        variant: 'blue',
        moving: true,
        speed: 14 + difficulty * 10,
      });
      items.push({ type: 'barrier_low', lane: hurdleLane, z: zStart + 22 });
      // Clean coin ribbon in safe lane
      for (let i = 0; i < 6; i++) {
        coins.push({ lane: safeLane, z: zStart + 8 + i * 4.2, y: 1.0 });
      }
    } else if (pattern === 4) {
      // Pattern 4: High-Speed Hurdle Slalom (Jump -> Roll -> Jump)
      const perm = [...lanes].sort(() => rng() - 0.5);
      items.push({ type: 'barrier_low', lane: perm[0], z: zStart + 10 });
      items.push({ type: 'barrier_high', lane: perm[1], z: zStart + 22 });
      items.push({ type: 'barrier_low', lane: perm[2], z: zStart + 34 });

      // Jump arc on barrier 1
      for (let i = -2; i <= 2; i++) {
        coins.push({ lane: perm[0], z: zStart + 10 + i * 2.0, y: 1.0 + (2.3 - Math.abs(i) * 0.72) });
      }
      // Low roll coins under barrier 2
      for (let i = 0; i < 4; i++) {
        coins.push({ lane: perm[1], z: zStart + 17 + i * 2.8, y: 0.85 });
      }
    } else if (pattern === 5) {
      // Pattern 5: Double Ramp Choice (Pick Left or Right Roof!)
      addRampAndTrain(items, coins, -1, zStart + 8, 18, 'red');
      addRampAndTrain(items, coins, 1, zStart + 8, 18, 'blue');
      items.push({ type: 'barrier_tall', lane: 0, z: zStart + 22 });
    } else {
      // Pattern 6: Tall Barricade + Stationary Train + Coin Zigzag
      const trainLane = pick(rng, lanes);
      const others = lanes.filter((l) => l !== trainLane);
      items.push({ type: 'train', lane: trainLane, z: zStart + 22, length: 18, variant: 'red', moving: false });
      items.push({ type: 'barrier_tall', lane: others[0], z: zStart + 16 });
      items.push({ type: 'barrier_high', lane: others[1], z: zStart + 28 });
      for (let i = 0; i < 6; i++) {
        coins.push({ lane: others[1], z: zStart + 8 + i * 4.0, y: 1.0 });
      }
    }

    // Power-up spawn (~34% chance per chunk, placed cleanly on roof or open ground)
    if (rng() < 0.34) {
      const types = ['jetpack', 'magnet', 'sneakers', 'multiplier'];
      const pType = pick(rng, types);
      const roofTrain = items.find((it) => it.type === 'train' && !it.moving);
      if (roofTrain && rng() < 0.55) {
        powerups.push({
          type: pType,
          lane: roofTrain.lane,
          z: roofTrain.z,
          y: 4.55,
        });
      } else {
        // Pick a lane without a tall barrier/train at zStart + 22
        const clearLane = lanes.find(
          (l) => !items.some((it) => it.lane === l && Math.abs(it.z - (zStart + 14)) < 10)
        );
        if (clearLane !== undefined) {
          powerups.push({ type: pType, lane: clearLane, z: zStart + 14, y: 1.35 });
        }
      }
    }

    return { items, coins, powerups, length: CHUNK_LEN };
  }

  return { createRNG, generateChunk, CHUNK_LEN };
})();
