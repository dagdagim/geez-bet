/**
 * GreyHouse Pro - Centralized Realistic Greyhound Racing Odds Engine
 * Supports Node.js CommonJS and browser window global.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.OddsEngine = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var DEFAULT_ODDS_CONFIG = {
    overroundMargin: 0.10,       // 110% overround (10% house margin)
    placeMargin: 0.12,           // 112% overround for place market
    exactaMargin: 0.18,          // 118% overround for exacta market
    minOdds: 1.15,               // minimum decimal odds offered
    maxOdds: 51.00,              // maximum decimal odds offered
    updateIntervalSeconds: 5,    // live odds movement interval
    freezeCutoffSeconds: 15,     // locks 15s before race start
  };

  /**
   * Computes raw composite rating score for a greyhound based on racing attributes.
   */
  function calculateDogRating(dog, trackCondition) {
    var attrs = dog.attributes || { speed: 80, acceleration: 80, stamina: 80, consistency: 80, trapPreference: dog.trap, recentForm: [2, 2, 2] };
    var speed = attrs.speed;
    var acceleration = attrs.acceleration;
    var stamina = attrs.stamina;
    var consistency = attrs.consistency;
    var trapPreference = attrs.trapPreference || dog.trap;
    var recentForm = attrs.recentForm || [2, 2, 2];

    var speedWeight = 0.35;
    var accelWeight = 0.25;
    var staminaWeight = 0.25;
    var consistencyWeight = 0.15;

    if (trackCondition === 'WET') {
      speedWeight = 0.30;
      staminaWeight = 0.30;
    } else if (trackCondition === 'HEAVY') {
      speedWeight = 0.25;
      staminaWeight = 0.35;
    } else if (trackCondition === 'FAST') {
      speedWeight = 0.40;
      staminaWeight = 0.20;
    }

    var baseScore = (speed * speedWeight) +
                    (acceleration * accelWeight) +
                    (stamina * staminaWeight) +
                    (consistency * consistencyWeight);

    // Trap preference penalty/bonus
    var trapDiff = Math.abs(dog.trap - trapPreference);
    var trapAdjustment = 1.0 - (trapDiff * 0.015);

    // Rail bias on tight corners (Trap 1 & 2 advantage)
    var railBonus = 0;
    if (dog.trap === 1) railBonus = 1.5;
    if (dog.trap === 2) railBonus = 0.8;

    // Form factor
    var formSum = 0;
    for (var i = 0; i < recentForm.length; i++) formSum += recentForm[i];
    var formAvg = formSum / (recentForm.length || 1);
    var formBonus = Math.max(-2, (3.5 - formAvg) * 0.8);

    return (baseScore * trapAdjustment) + railBonus + formBonus;
  }

  /**
   * Converts raw rating scores into strictly normalized win probabilities using Softmax.
   * Guarantees all 6 probabilities sum exactly to 1.0000.
   */
  function calculateNormalizedWinProbabilities(dogs, trackCondition) {
    if (!dogs || dogs.length === 0) return [];

    var ratings = dogs.map(function (d) {
      return calculateDogRating(d, trackCondition || 'NORMAL');
    });

    var temperature = 8.5;
    var maxRating = -Infinity;
    for (var i = 0; i < ratings.length; i++) {
      if (ratings[i] > maxRating) maxRating = ratings[i];
    }

    var expScores = [];
    var sumExp = 0;
    for (var j = 0; j < ratings.length; j++) {
      var expVal = Math.exp((ratings[j] - maxRating) / temperature);
      expScores.push(expVal);
      sumExp += expVal;
    }

    var probabilities = expScores.map(function (score) {
      return score / sumExp;
    });

    // Round to 4 decimal places and adjust residual to guarantee sum = 1.0000
    var rounded = probabilities.map(function (p) {
      return Math.round(p * 10000) / 10000;
    });

    var currentSum = 0;
    for (var k = 0; k < rounded.length; k++) currentSum += rounded[k];
    var residual = Math.round((1.0 - currentSum) * 10000) / 10000;

    if (residual !== 0) {
      var maxIdx = 0;
      for (var m = 1; m < rounded.length; m++) {
        if (rounded[m] > rounded[maxIdx]) maxIdx = m;
      }
      rounded[maxIdx] = Math.round((rounded[maxIdx] + residual) * 10000) / 10000;
    }

    return rounded;
  }

  /**
   * Converts probabilities into fair decimal odds and offered decimal odds with overround.
   * Fair Odds = 1 / P
   * Offered Odds = 1 / (P * (1 + margin))
   */
  function convertToDecimalOdds(probabilities, config) {
    config = config || DEFAULT_ODDS_CONFIG;
    var overroundFactor = 1 + config.overroundMargin;

    var fairOdds = probabilities.map(function (p) {
      if (p <= 0.0001) return config.maxOdds;
      return Math.round((1 / p) * 100) / 100;
    });

    var offeredOdds = probabilities.map(function (p) {
      if (p <= 0.0001) return config.maxOdds;
      var raw = 1 / (p * overroundFactor);
      var rounded = Math.round(raw * 20) / 20; // 0.05 step
      return Math.min(config.maxOdds, Math.max(config.minOdds, rounded));
    });

    return { fairOdds: fairOdds, offeredOdds: offeredOdds };
  }

  /**
   * Harville probability formula for Place (Top 2 finish).
   */
  function calculatePlaceProbabilities(winProbabilities) {
    var n = winProbabilities.length;
    var placeProbs = [];

    for (var i = 0; i < n; i++) {
      var pI = winProbabilities[i];
      var probTop2 = pI;

      for (var j = 0; j < n; j++) {
        if (j === i) continue;
        var pJ = winProbabilities[j];
        probTop2 += pJ * (pI / (1 - pJ));
      }

      placeProbs.push(Math.min(0.95, Math.max(0.05, probTop2)));
    }

    return placeProbs;
  }

  function convertToPlaceOdds(placeProbabilities, config) {
    config = config || DEFAULT_ODDS_CONFIG;
    var placeOverround = 1 + (config.placeMargin / 2);

    return placeProbabilities.map(function (prob) {
      var raw = 1 / (prob * placeOverround);
      var rounded = Math.round(raw * 20) / 20;
      return Math.min(25.00, Math.max(1.05, rounded));
    });
  }

  /**
   * Harville formula for Exacta (1st and 2nd in exact order).
   * P(i 1st, j 2nd) = P(i) * [P(j) / (1 - P(i))]
   */
  function calculateExactaMarket(dogs, winProbabilities, config) {
    config = config || DEFAULT_ODDS_CONFIG;
    var exacta = [];
    var n = dogs.length;
    var exactaOverround = 1 + config.exactaMargin;

    for (var i = 0; i < n; i++) {
      for (var j = 0; j < n; j++) {
        if (i === j) continue;

        var pI = winProbabilities[i];
        var pJ = winProbabilities[j];
        var probExacta = pI * (pJ / (1 - pI));

        var fair = Math.round((1 / probExacta) * 100) / 100;
        var rawOffered = 1 / (probExacta * exactaOverround);
        var offered = Math.min(150.00, Math.max(2.50, Math.round(rawOffered * 10) / 10));

        exacta.push({
          firstTrap: dogs[i].trap,
          secondTrap: dogs[j].trap,
          firstDogName: dogs[i].name,
          secondDogName: dogs[j].name,
          fairOdds: fair,
          offeredOdds: offered,
        });
      }
    }

    return exacta;
  }

  /**
   * Generates full DogOdds snapshot for all runners.
   */
  function generateRaceOdds(dogs, trackCondition, config) {
    config = config || DEFAULT_ODDS_CONFIG;
    var winProbs = calculateNormalizedWinProbabilities(dogs, trackCondition);
    var oddsObj = convertToDecimalOdds(winProbs, config);
    var placeProbs = calculatePlaceProbabilities(winProbs);
    var placeOdds = convertToPlaceOdds(placeProbs, config);
    var exacta = calculateExactaMarket(dogs, winProbs, config);

    var odds = dogs.map(function (dog, idx) {
      return {
        dogId: dog.id,
        trap: dog.trap,
        name: dog.name,
        attributes: dog.attributes,
        winProbability: winProbs[idx],
        fairDecimalOdds: oddsObj.fairOdds[idx],
        offeredDecimalOdds: oddsObj.offeredOdds[idx],
        placeOdds: placeOdds[idx],
        movement: 'steady',
        previousOfferedOdds: oddsObj.offeredOdds[idx],
      };
    });

    return { odds: odds, exacta: exacta };
  }

  /**
   * Simulates pre-race market volume ticks and odds movements.
   */
  function simulateMarketOddsTick(currentOdds, config, volatility) {
    config = config || DEFAULT_ODDS_CONFIG;
    volatility = volatility || 0.04;

    return currentOdds.map(function (dog) {
      var prev = dog.offeredDecimalOdds;
      var pullToFair = (dog.fairDecimalOdds * 0.9 - prev) * 0.1;
      var randomShift = (Math.random() - 0.5) * volatility * prev + pullToFair;

      var rawNew = prev + randomShift;
      var clampedNew = Math.min(
        config.maxOdds,
        Math.max(config.minOdds, Math.round(rawNew * 20) / 20)
      );

      var movement = 'steady';
      if (clampedNew > prev + 0.01) {
        movement = 'up';
      } else if (clampedNew < prev - 0.01) {
        movement = 'down';
      }

      return {
        dogId: dog.dogId,
        trap: dog.trap,
        name: dog.name,
        attributes: dog.attributes,
        winProbability: dog.winProbability,
        fairDecimalOdds: dog.fairDecimalOdds,
        offeredDecimalOdds: clampedNew,
        placeOdds: dog.placeOdds,
        movement: movement,
        previousOfferedOdds: prev,
      };
    });
  }

  return {
    DEFAULT_ODDS_CONFIG: DEFAULT_ODDS_CONFIG,
    calculateDogRating: calculateDogRating,
    calculateNormalizedWinProbabilities: calculateNormalizedWinProbabilities,
    convertToDecimalOdds: convertToDecimalOdds,
    calculatePlaceProbabilities: calculatePlaceProbabilities,
    convertToPlaceOdds: convertToPlaceOdds,
    calculateExactaMarket: calculateExactaMarket,
    generateRaceOdds: generateRaceOdds,
    simulateMarketOddsTick: simulateMarketOddsTick,
  };
});
