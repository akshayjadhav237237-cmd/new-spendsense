/**
 * SpendSense v2 - Categorizer Feature Comprehensive Unit Tests
 * 
 * Verifies:
 * 1. 80+ diverse Indian merchant strings mapped to the 12 default categories.
 * 2. Realistic noisy UPI, SMS, and POS merchant transaction strings.
 * 3. Consistent return format: strictly top 3 candidates sorted by confidence.
 * 4. Learning reinforcement:
 *    - Recording new merchant mappings via `recordCategoryMapping`
 *    - Confidence boosting with frequency weighting
 *    - Querying rules with `getLearnedRules`
 *    - Updating rules with `updateLearnedRule`
 *    - Deleting rules with `deleteLearnedRule`
 * 5. Edge cases (empty strings, symbols, uppercase, punctuation).
 */

import {
  suggestCategory,
  recordCategoryMapping,
  getLearnedRules,
  updateLearnedRule,
  deleteLearnedRule,
  clearAllLearnedRules,
  cleanMerchantToken,
} from '../categorizerEngine';

interface TestResult {
  name: string;
  passed: boolean;
  details?: string;
}

const results: TestResult[] = [];

function assert(condition: boolean, name: string, details?: string) {
  results.push({
    name,
    passed: condition,
    details: condition ? undefined : details,
  });
  const symbol = condition ? '✓' : '✗';
  console.log(`  ${symbol} ${name}`);
  if (!condition && details) {
    console.error(`      -> ${details}`);
  }
}

async function runTests() {
  console.log('====================================================');
  console.log('SPENDSENSE v2 - CATEGORIZER ENGINE UNIT TESTS');
  console.log('====================================================\n');

  // Clear previous test state
  await clearAllLearnedRules();

  // ----------------------------------------------------
  // SUITE 1: 50+ Diverse Merchant Strings
  // ----------------------------------------------------
  console.log('Suite 1: 50+ Diverse Indian Merchants & Keywords');

  const merchantTestCases: Array<{ input: string; expectedCategory: string }> = [
    // 1. Food (cat_food)
    { input: 'Swiggy', expectedCategory: 'cat_food' },
    { input: 'Zomato', expectedCategory: 'cat_food' },
    { input: 'Blinkit', expectedCategory: 'cat_food' },
    { input: 'Zepto', expectedCategory: 'cat_food' },
    { input: 'McDonalds', expectedCategory: 'cat_food' },
    { input: 'KFC', expectedCategory: 'cat_food' },
    { input: 'Burger King', expectedCategory: 'cat_food' },
    { input: 'Dominos', expectedCategory: 'cat_food' },
    { input: 'Haldirams', expectedCategory: 'cat_food' },
    { input: 'canteen', expectedCategory: 'cat_food' },
    { input: 'Behrouz Biryani', expectedCategory: 'cat_food' },
    { input: 'Bikanervala', expectedCategory: 'cat_food' },
    { input: 'D-Mart grocery', expectedCategory: 'cat_food' },

    // 2. Transport (cat_transport)
    { input: 'Uber', expectedCategory: 'cat_transport' },
    { input: 'Ola', expectedCategory: 'cat_transport' },
    { input: 'Rapido', expectedCategory: 'cat_transport' },
    { input: 'IRCTC', expectedCategory: 'cat_transport' },
    { input: 'metro', expectedCategory: 'cat_transport' },
    { input: 'Delhi Metro', expectedCategory: 'cat_transport' },
    { input: 'petrol', expectedCategory: 'cat_transport' },
    { input: 'Shell petrol', expectedCategory: 'cat_transport' },
    { input: 'Fastag', expectedCategory: 'cat_transport' },
    { input: 'RedBus', expectedCategory: 'cat_transport' },
    { input: 'IndiGo flight', expectedCategory: 'cat_transport' },
    { input: 'Namma Yatri', expectedCategory: 'cat_transport' },

    // 3. Study (cat_study)
    { input: 'college fees', expectedCategory: 'cat_study' },
    { input: 'Coursera', expectedCategory: 'cat_study' },
    { input: 'Udemy', expectedCategory: 'cat_study' },
    { input: 'Unacademy', expectedCategory: 'cat_study' },
    { input: 'Physics Wallah', expectedCategory: 'cat_study' },
    { input: 'stationery', expectedCategory: 'cat_study' },
    { input: 'tuition fees', expectedCategory: 'cat_study' },
    { input: 'textbook xerox', expectedCategory: 'cat_study' },
    { input: 'exam fee', expectedCategory: 'cat_study' },

    // 4. Health (cat_health)
    { input: 'Apollo', expectedCategory: 'cat_health' },
    { input: 'Apollo Pharmacy', expectedCategory: 'cat_health' },
    { input: 'PharmEasy', expectedCategory: 'cat_health' },
    { input: 'Tata 1mg', expectedCategory: 'cat_health' },
    { input: 'Dr Lal Pathlabs', expectedCategory: 'cat_health' },
    { input: 'Practo consultation', expectedCategory: 'cat_health' },
    { input: 'Lenskart spectacles', expectedCategory: 'cat_health' },
    { input: 'Max Hospital', expectedCategory: 'cat_health' },

    // 5. Shopping (cat_shopping)
    { input: 'Amazon', expectedCategory: 'cat_shopping' },
    { input: 'Flipkart', expectedCategory: 'cat_shopping' },
    { input: 'Myntra', expectedCategory: 'cat_shopping' },
    { input: 'Ajio', expectedCategory: 'cat_shopping' },
    { input: 'Meesho', expectedCategory: 'cat_shopping' },
    { input: 'Decathlon', expectedCategory: 'cat_shopping' },
    { input: 'Zara clothing', expectedCategory: 'cat_shopping' },
    { input: 'Croma electronics', expectedCategory: 'cat_shopping' },
    { input: 'Reliance Digital', expectedCategory: 'cat_shopping' },

    // 6. Entertainment (cat_entertainment)
    { input: 'BookMyShow', expectedCategory: 'cat_entertainment' },
    { input: 'Netflix', expectedCategory: 'cat_entertainment' },
    { input: 'Spotify', expectedCategory: 'cat_entertainment' },
    { input: 'PVR cinemas', expectedCategory: 'cat_entertainment' },
    { input: 'Disney+ Hotstar', expectedCategory: 'cat_entertainment' },
    { input: 'SonyLIV', expectedCategory: 'cat_entertainment' },
    { input: 'Steam gaming', expectedCategory: 'cat_entertainment' },

    // 7. Utilities (cat_utilities)
    { input: 'broadband', expectedCategory: 'cat_utilities' },
    { input: 'dth', expectedCategory: 'cat_utilities' },
    { input: 'Bescom electricity bill', expectedCategory: 'cat_utilities' },
    { input: 'Tata Play', expectedCategory: 'cat_utilities' },
    { input: 'ACT Fibernet', expectedCategory: 'cat_utilities' },
    { input: 'BSES Rajdhani', expectedCategory: 'cat_utilities' },
    { input: 'Indane gas cylinder', expectedCategory: 'cat_utilities' },

    // 8. Rent (cat_rent)
    { input: 'rent', expectedCategory: 'cat_rent' },
    { input: 'house rent', expectedCategory: 'cat_rent' },
    { input: 'flat rent payment', expectedCategory: 'cat_rent' },
    { input: 'Stanza Living PG rent', expectedCategory: 'cat_rent' },

    // 9. Gym (cat_gym)
    { input: 'Cult.fit', expectedCategory: 'cat_gym' },
    { input: 'gym', expectedCategory: 'cat_gym' },
    { input: 'Golds Gym membership', expectedCategory: 'cat_gym' },
    { input: 'Anytime Fitness', expectedCategory: 'cat_gym' },
    { input: 'MuscleBlaze whey protein', expectedCategory: 'cat_gym' },

    // 10. Coffee (cat_coffee)
    { input: 'Starbucks', expectedCategory: 'cat_coffee' },
    { input: 'Blue Tokai', expectedCategory: 'cat_coffee' },
    { input: 'Third Wave Coffee', expectedCategory: 'cat_coffee' },
    { input: 'Chai Point', expectedCategory: 'cat_coffee' },
    { input: 'Cafe Coffee Day', expectedCategory: 'cat_coffee' },
    { input: 'Chaayos masala chai', expectedCategory: 'cat_coffee' },

    // 11. Recharge (cat_recharge)
    { input: 'Jio', expectedCategory: 'cat_recharge' },
    { input: 'Airtel', expectedCategory: 'cat_recharge' },
    { input: 'Vi', expectedCategory: 'cat_recharge' },
    { input: 'Vodafone Idea', expectedCategory: 'cat_recharge' },
    { input: 'mobile recharge prepaid', expectedCategory: 'cat_recharge' },

    // 12. Other (cat_other)
    { input: 'temple donation', expectedCategory: 'cat_other' },
    { input: 'ATM cash withdrawal', expectedCategory: 'cat_other' },
    { input: 'traffic challan penalty', expectedCategory: 'cat_other' },
    { input: 'PM Cares fund', expectedCategory: 'cat_other' },
  ];

  for (const tc of merchantTestCases) {
    const suggestions = await suggestCategory(tc.input);
    const top = suggestions[0];
    const match = top?.categoryId === tc.expectedCategory;
    assert(
      match,
      `Categorize "${tc.input}" -> ${tc.expectedCategory}`,
      `Got ${top?.categoryId} (confidence ${top?.confidence}) instead of ${tc.expectedCategory}`
    );
  }

  // ----------------------------------------------------
  // SUITE 2: Complex Real-World UPI and Banking Strings
  // ----------------------------------------------------
  console.log('\nSuite 2: Complex Banking & UPI Transaction Strings');

  const complexStrings = [
    { text: 'UPI/Swiggy-1940294/order@icici/ref4820', expectedCategory: 'cat_food' },
    { text: 'POS DEBIT - STARBUCKS COFFEE KORAMANGALA', expectedCategory: 'cat_coffee' },
    { text: 'Auto-debit Netflix Monthly Subscription USD', expectedCategory: 'cat_entertainment' },
    { text: 'IRCTC TICKET BOOKING REF#982402 NEW DELHI', expectedCategory: 'cat_transport' },
    { text: 'HPCL PETROL PUMP ELECTRONIC CITY', expectedCategory: 'cat_transport' },
    { text: 'APOLLO PHARMACY STORE #124 BANGALORE', expectedCategory: 'cat_health' },
    { text: 'ZEPTO 10 MIN GROCERY ORDER #8819', expectedCategory: 'cat_food' },
    { text: 'BESCOM ELECTRICITY ONLINE BILL PAYMENT', expectedCategory: 'cat_utilities' },
    { text: 'CULT.FIT CULT PASS ELITE RENEWAL', expectedCategory: 'cat_gym' },
    { text: 'TUITION FEES PAYMENT TO PROF SHARMA', expectedCategory: 'cat_study' },
  ];

  for (const cs of complexStrings) {
    const suggestions = await suggestCategory(cs.text);
    const top = suggestions[0];
    assert(
      top?.categoryId === cs.expectedCategory,
      `Clean & predict complex string: "${cs.text.slice(0, 30)}..." -> ${cs.expectedCategory}`,
      `Got ${top?.categoryId} (${top?.confidence})`
    );
  }

  // ----------------------------------------------------
  // SUITE 3: Contract & Format Verification
  // ----------------------------------------------------
  console.log('\nSuite 3: Return Contract (Top 3 Candidates, Sorted)');

  const testSuggestions = await suggestCategory('Swiggy');
  assert(Array.isArray(testSuggestions), 'Returns array');
  assert(testSuggestions.length === 3, 'Returns exactly 3 candidates');
  assert(
    testSuggestions[0].confidence >= testSuggestions[1].confidence &&
    testSuggestions[1].confidence >= testSuggestions[2].confidence,
    'Candidates are sorted in descending confidence order'
  );
  assert(
    testSuggestions.every((c) => c.confidence >= 0 && c.confidence <= 1),
    'All confidences are valid numbers between 0.0 and 1.0'
  );
  assert(
    testSuggestions.every((c) => Boolean(c.categoryId && c.reason)),
    'All candidates have categoryId and explanation reason'
  );

  // ----------------------------------------------------
  // SUITE 4: Learning Reinforcement & Custom Rules
  // ----------------------------------------------------
  console.log('\nSuite 4: Learning Reinforcement (recordCategoryMapping & hits)');

  const customMerchant = 'kalyan_sweets_local';

  // 1. Initial suggestion without learned rule
  const initialSuggestions = await suggestCategory(customMerchant);
  console.log(`    Initial suggestion for "${customMerchant}": ${initialSuggestions[0].categoryId}`);

  // 2. Teach custom mapping: map to cat_food
  await recordCategoryMapping(customMerchant, 'cat_food');

  const learnedSuggestions1 = await suggestCategory(customMerchant);
  assert(
    learnedSuggestions1[0].categoryId === 'cat_food',
    'Learned rule correctly applies to custom merchant',
    `Expected cat_food, got ${learnedSuggestions1[0].categoryId}`
  );
  assert(
    learnedSuggestions1[0].confidence >= 0.90,
    'Learned rule receives high confidence score (>= 0.90)',
    `Confidence: ${learnedSuggestions1[0].confidence}`
  );
  assert(
    learnedSuggestions1[0].reason.includes('Learned rule'),
    'Reason explicitly identifies learned rule reinforcement',
    `Reason: ${learnedSuggestions1[0].reason}`
  );

  // 3. Reinforce with second hit (frequency boost)
  await recordCategoryMapping(customMerchant, 'cat_food');
  const learnedSuggestions2 = await suggestCategory(customMerchant);
  assert(
    learnedSuggestions2[0].reason.includes('2 times'),
    'Hit counter increments upon subsequent learning confirmation',
    `Reason: ${learnedSuggestions2[0].reason}`
  );

  // 4. Query all rules via getLearnedRules
  const allRules = await getLearnedRules();
  const ruleItem = allRules.find((r) => r.token.includes('kalyan_sweets') || r.token.includes('kalyan sweets'));
  assert(Boolean(ruleItem), 'getLearnedRules() contains newly learned rule');
  assert(ruleItem?.hits === 2, 'Learned rule item reflects hit count of 2');

  // 5. Update learned rule category (e.g. user changes mind)
  await updateLearnedRule(customMerchant, 'cat_coffee');
  const updatedSuggestions = await suggestCategory(customMerchant);
  assert(
    updatedSuggestions[0].categoryId === 'cat_coffee',
    'updateLearnedRule() redirects predictions to updated category',
    `Expected cat_coffee, got ${updatedSuggestions[0].categoryId}`
  );

  // 6. Delete learned rule
  await deleteLearnedRule(customMerchant);
  const rulesAfterDelete = await getLearnedRules();
  assert(
    !rulesAfterDelete.some((r) => r.token.includes('kalyan_sweets') || r.token.includes('kalyan sweets')),
    'deleteLearnedRule() successfully removes rule'
  );

  // ----------------------------------------------------
  // SUITE 5: Edge Cases & Sanitization
  // ----------------------------------------------------
  console.log('\nSuite 5: Edge Cases & Token Cleaning');

  const emptyRes = await suggestCategory('');
  assert(emptyRes.length === 3, 'Empty string gracefully returns 3 fallbacks');

  const spacesRes = await suggestCategory('     ');
  assert(spacesRes.length === 3, 'Whitespace string gracefully returns 3 fallbacks');

  const symbolsRes = await suggestCategory('@@@###$$$%%%');
  assert(symbolsRes.length === 3, 'Symbols gracefully return 3 fallbacks without throwing');

  const cleanedToken = cleanMerchantToken('UPI/swiggy-9402@paytm/Order123');
  assert(
    cleanedToken === 'swiggy',
    'cleanMerchantToken cleans noisy UPI strings to canonical merchant',
    `Got "${cleanedToken}"`
  );

  // Summary
  const passedCount = results.filter((r) => r.passed).length;
  const totalCount = results.length;
  console.log('\n====================================================');
  console.log(`TOTAL: ${passedCount}/${totalCount} TESTS PASSED`);
  console.log('====================================================');

  if (passedCount !== totalCount) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
