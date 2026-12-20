/**
 * GreyHouse Pro - Deterministic Race Simulation & Settlement Engine
 * Supports Node.js CommonJS and browser window global.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SimulationEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // Mulberry32 32-bit deterministic PRNG
  function createSeededRng(seedString) {
    var h = 1779033703 ^ seedString.length;
    for (var i = 0; i < seedString.length; i++) {
      h = Math.imul(h ^ seedString.charCodeAt(i), 3432918353);
      h = (h << 13) | (h >>> 19);
    }
    return function () {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      return ((h ^= h >>> 16) >>> 0) / 4294967296;
    };
  }

  /**
   * Deterministic server-authoritative race simulation.
   * Pure function: given the exact same seed, dogs, and track condition,
   * it produces the EXACT SAME finish order, times, and margins every time.
   */
  function simulateRace(seed, dogs, trackCondition) {
    var rng = createSeededRng(seed || 'greyhouse-default-seed');

    var baseTime = 28.40;
    if (trackCondition === 'FAST') baseTime = 28.10;
    if (trackCondition === 'WET') baseTime = 28.85;
    if (trackCondition === 'HEAVY') baseTime = 29.30;

    var scores = dogs.map(function (dog) {
      var attrs = dog.attributes || { speed: 80, acceleration: 80, stamina: 80, consistency: 80, trapPreference: dog.trap };
      var varianceFactor = ((100 - attrs.consistency) / 100) * 3.5;
      var randomShift = (rng() - 0.5) * varianceFactor;

      var startEffort = (attrs.acceleration / 100) * 25;
      var paceEffort = (attrs.speed / 100) * 45;
      var finishEffort = (attrs.stamina / 100) * 30;

      var trapDiff = Math.abs(dog.trap - (attrs.trapPreference || dog.trap));
      var trapSuitability = 1.0 - (trapDiff * 0.012);
      var railBonus = (dog.trap === 1 ? 0.8 : dog.trap === 2 ? 0.4 : 0);

      var totalScore = (startEffort + paceEffort + finishEffort + railBonus + randomShift) * trapSuitability;

      return {
        dogId: dog.id,
        trap: dog.trap,
        name: dog.name,
        score: totalScore,
      };
    });

    // Sort by performance score descending
    scores.sort(function (a, b) {
      return b.score - a.score;
    });

    var finishOrder = scores.map(function (s) { return s.dogId; });

    var winnerJitter = (rng() - 0.5) * 0.2;
    var winnerTime = Math.round((baseTime + winnerJitter) * 100) / 100;

    var finishTimes = [];
    var margins = [];

    for (var i = 0; i < scores.length; i++) {
      if (i === 0) {
        finishTimes.push(winnerTime);
        margins.push('-');
      } else {
        var prevTime = finishTimes[i - 1];
        var diff = scores[i - 1].score - scores[i].score;
        var timeDelta = Math.max(0.02, Math.round((diff * 0.035 + (rng() * 0.04)) * 100) / 100);
        var currentTime = Math.round((prevTime + timeDelta) * 100) / 100;
        finishTimes.push(currentTime);

        var lengths = Math.round((timeDelta / 0.07) * 4) / 4;
        if (lengths <= 0.25) margins.push('0.25L');
        else if (lengths <= 0.5) margins.push('0.5L');
        else if (lengths <= 0.75) margins.push('0.75L');
        else margins.push(lengths + 'L');
      }
    }

    var photoFinish = (finishTimes[1] - finishTimes[0]) <= 0.06;

    return {
      finishOrder: finishOrder,
      finishTimes: finishTimes,
      margins: margins,
      photoFinish: photoFinish,
      seed: seed,
      simulatedAt: new Date().toISOString(),
    };
  }

  /**
   * Evaluates a demo bet against the finish order.
   */
  function evaluateBet(bet, finishOrder) {
    if (!finishOrder || finishOrder.length < 2) {
      return { won: false, payout: bet.stake, status: 'VOID' };
    }

    var firstPlaceId = finishOrder[0];
    var secondPlaceId = finishOrder[1];
    var won = false;

    if (bet.type === 'WIN') {
      won = (bet.selection.dogId === firstPlaceId);
    } else if (bet.type === 'PLACE') {
      won = (bet.selection.dogId === firstPlaceId || bet.selection.dogId === secondPlaceId);
    } else if (bet.type === 'EXACTA') {
      won = (bet.selection.firstTrap === firstPlaceId && bet.selection.secondTrap === secondPlaceId);
    }

    var payout = won ? Math.round(bet.stake * bet.acceptedOdds * 100) / 100 : 0;

    return {
      won: won,
      payout: payout,
      status: won ? 'WON' : 'LOST',
    };
  }

  return {
    createSeededRng: createSeededRng,
    simulateRace: simulateRace,
    evaluateBet: evaluateBet,
  };
});
