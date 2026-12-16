/**
 * SpendSense v2 - Voice Parser Comprehensive Unit Tests
 * 65+ unit tests covering English, Hindi, Hinglish, word orders, currency identifiers,
 * relative dates, Devanagari script, and edge cases.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import { parseVoiceExpense } from '../voiceParser';

// Reference date: Wednesday, Nov 18, 2026, 12:00:00 UTC
const REF_TIMESTAMP = new Date('2026-11-18T12:00:00Z').getTime();

describe('Voice Parser Suite', () => {
  // -------------------------------------------------------------------------
  // 1. Core Prompt Specification Examples
  // -------------------------------------------------------------------------
  describe('1. Core Prompt Specification Examples', () => {
    it('1. parses "200 chai" (amount first)', () => {
      const res = parseVoiceExpense('200 chai', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
      assert.strictEqual(res.date, REF_TIMESTAMP);
      assert.strictEqual(res.raw, '200 chai');
    });

    it('2. parses "chai 200 rupees" (description first, currency marker)', () => {
      const res = parseVoiceExpense('chai 200 rupees', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
      assert.strictEqual(res.date, REF_TIMESTAMP);
    });

    it('3. parses "auto 80 yesterday" (relative date yesterday)', () => {
      const res = parseVoiceExpense('auto 80 yesterday', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 80);
      assert.strictEqual(res.description.toLowerCase(), 'auto');
      const expectedYesterday = new Date(REF_TIMESTAMP);
      expectedYesterday.setDate(expectedYesterday.getDate() - 1);
      assert.strictEqual(res.date, expectedYesterday.getTime());
    });

    it('4. parses "do sau rupaye chai" (Hindi hundreds & currency)', () => {
      const res = parseVoiceExpense('do sau rupaye chai', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
    });

    it('5. parses "paanch sau recharge" (Hindi 500)', () => {
      const res = parseVoiceExpense('paanch sau recharge', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 500);
      assert.strictEqual(res.description.toLowerCase(), 'recharge');
    });

    it('6. parses "ek hazaar petrol" (Hindi 1000)', () => {
      const res = parseVoiceExpense('ek hazaar petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1000);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('7. parses "teen sau pachas dmart" (Hindi compound 350)', () => {
      const res = parseVoiceExpense('teen sau pachas dmart', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 350);
      assert.strictEqual(res.description.toLowerCase(), 'dmart');
    });
  });

  // -------------------------------------------------------------------------
  // 2. Hindi/Hinglish Number Words (Units 1 - 10)
  // -------------------------------------------------------------------------
  describe('2. Hindi/Hinglish Numbers (1 - 10)', () => {
    it('8. parses "ek chai 10 rupees"', () => {
      const res = parseVoiceExpense('ek chai 10 rupees', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 10);
    });

    it('9. parses "do sau petrol"', () => {
      const res = parseVoiceExpense('do sau petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('10. parses "teen sau grocery"', () => {
      const res = parseVoiceExpense('teen sau grocery', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 300);
      assert.strictEqual(res.description.toLowerCase(), 'grocery');
    });

    it('11. parses "chaar sau chalees dmart"', () => {
      const res = parseVoiceExpense('chaar sau chalees dmart', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 440);
      assert.strictEqual(res.description.toLowerCase(), 'dmart');
    });

    it('12. parses "chhe sau electricity bill"', () => {
      const res = parseVoiceExpense('chhe sau electricity bill', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 600);
      assert.strictEqual(res.description.toLowerCase(), 'electricity bill');
    });

    it('13. parses "saat sau dinner"', () => {
      const res = parseVoiceExpense('saat sau dinner', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 700);
      assert.strictEqual(res.description.toLowerCase(), 'dinner');
    });

    it('14. parses "aath sau medicine"', () => {
      const res = parseVoiceExpense('aath sau medicine', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 800);
      assert.strictEqual(res.description.toLowerCase(), 'medicine');
    });

    it('15. parses "nau sau shirt"', () => {
      const res = parseVoiceExpense('nau sau shirt', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 900);
      assert.strictEqual(res.description.toLowerCase(), 'shirt');
    });

    it('16. parses "das rupaye biscuit"', () => {
      const res = parseVoiceExpense('das rupaye biscuit', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 10);
      assert.strictEqual(res.description.toLowerCase(), 'biscuit');
    });
  });

  // -------------------------------------------------------------------------
  // 3. Hindi/Hinglish Numbers (11 - 20)
  // -------------------------------------------------------------------------
  describe('3. Hindi/Hinglish Numbers (11 - 20)', () => {
    it('17. parses "gyarah sau flight ticket"', () => {
      const res = parseVoiceExpense('gyarah sau flight ticket', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1100);
      assert.strictEqual(res.description.toLowerCase(), 'flight ticket');
    });

    it('18. parses "barah sau shoes"', () => {
      const res = parseVoiceExpense('barah sau shoes', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1200);
      assert.strictEqual(res.description.toLowerCase(), 'shoes');
    });

    it('19. parses "pandrah rupaye chai"', () => {
      const res = parseVoiceExpense('pandrah rupaye chai', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 15);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
    });

    it('20. parses "solah sau watch"', () => {
      const res = parseVoiceExpense('solah sau watch', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1600);
      assert.strictEqual(res.description.toLowerCase(), 'watch');
    });

    it('21. parses "unnis sau chair"', () => {
      const res = parseVoiceExpense('unnis sau chair', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1900);
      assert.strictEqual(res.description.toLowerCase(), 'chair');
    });

    it('22. parses "bees rupaye samosa"', () => {
      const res = parseVoiceExpense('bees rupaye samosa', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 20);
      assert.strictEqual(res.description.toLowerCase(), 'samosa');
    });
  });

  // -------------------------------------------------------------------------
  // 4. Hindi Multiples of 10 & 21-50
  // -------------------------------------------------------------------------
  describe('4. Hindi Multiples of 10 and 21 - 50', () => {
    it('23. parses "pachis rupaye juice"', () => {
      const res = parseVoiceExpense('pachis rupaye juice', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 25);
      assert.strictEqual(res.description.toLowerCase(), 'juice');
    });

    it('24. parses "tees rupaye chai"', () => {
      const res = parseVoiceExpense('tees rupaye chai', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 30);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
    });

    it('25. parses "chalees rupaye auto"', () => {
      const res = parseVoiceExpense('chalees rupaye auto', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 40);
      assert.strictEqual(res.description.toLowerCase(), 'auto');
    });

    it('26. parses "pachaas rupaye petrol"', () => {
      const res = parseVoiceExpense('pachaas rupaye petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 50);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('27. parses "saath rupaye dosa"', () => {
      const res = parseVoiceExpense('saath rupaye dosa', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 60);
      assert.strictEqual(res.description.toLowerCase(), 'dosa');
    });

    it('28. parses "sattar rupaye burger"', () => {
      const res = parseVoiceExpense('sattar rupaye burger', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 70);
      assert.strictEqual(res.description.toLowerCase(), 'burger');
    });

    it('29. parses "assi rupaye auto"', () => {
      const res = parseVoiceExpense('assi rupaye auto', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 80);
      assert.strictEqual(res.description.toLowerCase(), 'auto');
    });

    it('30. parses "nabbe rupaye coffee"', () => {
      const res = parseVoiceExpense('nabbe rupaye coffee', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 90);
      assert.strictEqual(res.description.toLowerCase(), 'coffee');
    });
  });

  // -------------------------------------------------------------------------
  // 5. Hundreds, Thousands, and Lakhs
  // -------------------------------------------------------------------------
  describe('5. Scale Multipliers (Hundreds, Thousands, Lakhs)', () => {
    it('31. parses "sau rupaye snacks"', () => {
      const res = parseVoiceExpense('sau rupaye snacks', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 100);
      assert.strictEqual(res.description.toLowerCase(), 'snacks');
    });

    it('32. parses "ek hazaar do sau dmart"', () => {
      const res = parseVoiceExpense('ek hazaar do sau dmart', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1200);
      assert.strictEqual(res.description.toLowerCase(), 'dmart');
    });

    it('33. parses "do hazaar paanch sau tablet"', () => {
      const res = parseVoiceExpense('do hazaar paanch sau tablet', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 2500);
      assert.strictEqual(res.description.toLowerCase(), 'tablet');
    });

    it('34. parses "paanch hazaar room rent"', () => {
      const res = parseVoiceExpense('paanch hazaar room rent', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 5000);
      assert.strictEqual(res.description.toLowerCase(), 'room rent');
    });

    it('35. parses "das hazaar college fee"', () => {
      const res = parseVoiceExpense('das hazaar college fee', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 10000);
      assert.strictEqual(res.description.toLowerCase(), 'college fee');
    });

    it('36. parses "bees hazaar laptop emi"', () => {
      const res = parseVoiceExpense('bees hazaar laptop emi', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 20000);
      assert.strictEqual(res.description.toLowerCase(), 'laptop emi');
    });

    it('37. parses "ek lakh bike payment"', () => {
      const res = parseVoiceExpense('ek lakh bike payment', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 100000);
      assert.strictEqual(res.description.toLowerCase(), 'bike payment');
    });
  });

  // -------------------------------------------------------------------------
  // 6. Special Fractional Compounds (dedh, dhaai, sava, paune, saadhe)
  // -------------------------------------------------------------------------
  describe('6. Fractional & Special Compounds', () => {
    it('38. parses "dedh sau samosa" (150)', () => {
      const res = parseVoiceExpense('dedh sau samosa', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 150);
      assert.strictEqual(res.description.toLowerCase(), 'samosa');
    });

    it('39. parses "dhaai sau coffee" (250)', () => {
      const res = parseVoiceExpense('dhaai sau coffee', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 250);
      assert.strictEqual(res.description.toLowerCase(), 'coffee');
    });

    it('40. parses "dhai sau snacks" (250 dialect variant)', () => {
      const res = parseVoiceExpense('dhai sau snacks', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 250);
      assert.strictEqual(res.description.toLowerCase(), 'snacks');
    });

    it('41. parses "dedh hazaar shoes" (1500)', () => {
      const res = parseVoiceExpense('dedh hazaar shoes', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1500);
      assert.strictEqual(res.description.toLowerCase(), 'shoes');
    });

    it('42. parses "dhaai hazaar jacket" (2500)', () => {
      const res = parseVoiceExpense('dhaai hazaar jacket', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 2500);
      assert.strictEqual(res.description.toLowerCase(), 'jacket');
    });

    it('43. parses "saadhe teen sau lunch" (350)', () => {
      const res = parseVoiceExpense('saadhe teen sau lunch', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 350);
      assert.strictEqual(res.description.toLowerCase(), 'lunch');
    });

    it('44. parses "saadhe chaar sau petrol" (450)', () => {
      const res = parseVoiceExpense('saadhe chaar sau petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 450);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('45. parses "sava sau sweets" (125)', () => {
      const res = parseVoiceExpense('sava sau sweets', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 125);
      assert.strictEqual(res.description.toLowerCase(), 'sweets');
    });

    it('46. parses "paune do sau ice cream" (175)', () => {
      const res = parseVoiceExpense('paune do sau ice cream', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 175);
      assert.strictEqual(res.description.toLowerCase(), 'ice cream');
    });

    it('47. parses "paune teen hazaar maintenance" (2750)', () => {
      const res = parseVoiceExpense('paune teen hazaar maintenance', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 2750);
      assert.strictEqual(res.description.toLowerCase(), 'maintenance');
    });
  });

  // -------------------------------------------------------------------------
  // 7. Currency Identifiers & Notation
  // -------------------------------------------------------------------------
  describe('7. Currency Identifiers (₹, Rs, INR, Bucks, Rupaye)', () => {
    it('48. parses "₹500 petrol"', () => {
      const res = parseVoiceExpense('₹500 petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 500);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('49. parses "rs 120 lunch"', () => {
      const res = parseVoiceExpense('rs 120 lunch', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 120);
      assert.strictEqual(res.description.toLowerCase(), 'lunch');
    });

    it('50. parses "Rs. 250 books"', () => {
      const res = parseVoiceExpense('Rs. 250 books', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 250);
      assert.strictEqual(res.description.toLowerCase(), 'books');
    });

    it('51. parses "50 bucks coffee"', () => {
      const res = parseVoiceExpense('50 bucks coffee', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 50);
      assert.strictEqual(res.description.toLowerCase(), 'coffee');
    });

    it('52. parses "inr 1200 train ticket"', () => {
      const res = parseVoiceExpense('inr 1200 train ticket', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1200);
      assert.strictEqual(res.description.toLowerCase(), 'train ticket');
    });

    it('53. parses "80 rupye auto"', () => {
      const res = parseVoiceExpense('80 rupye auto', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 80);
      assert.strictEqual(res.description.toLowerCase(), 'auto');
    });

    it('54. parses "200/- petrol"', () => {
      const res = parseVoiceExpense('200/- petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });
  });

  // -------------------------------------------------------------------------
  // 8. Relative Dates in English and Hindi
  // -------------------------------------------------------------------------
  describe('8. Relative Dates (kal, parso, yesterday, last monday, etc.)', () => {
    it('55. parses "swiggy 450 kal" (Hindi yesterday)', () => {
      const res = parseVoiceExpense('swiggy 450 kal', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 450);
      assert.strictEqual(res.description.toLowerCase(), 'swiggy');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 1);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('56. parses "parso movie 600" (Hindi day before yesterday)', () => {
      const res = parseVoiceExpense('parso movie 600', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 600);
      assert.strictEqual(res.description.toLowerCase(), 'movie');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 2);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('57. parses "day before yesterday petrol 500"', () => {
      const res = parseVoiceExpense('day before yesterday petrol 500', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 500);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 2);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('58. parses "last monday doctor 800"', () => {
      // REF_TIMESTAMP is Wednesday Nov 18, 2026. Last Monday was Nov 16, 2026 (-2 days)
      const res = parseVoiceExpense('last monday doctor 800', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 800);
      assert.strictEqual(res.description.toLowerCase(), 'doctor');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 2);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('59. parses "last week groceries 2000" (-7 days)', () => {
      const res = parseVoiceExpense('last week groceries 2000', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 2000);
      assert.strictEqual(res.description.toLowerCase(), 'groceries');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 7);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('60. parses "3 days ago medicine 420"', () => {
      const res = parseVoiceExpense('3 days ago medicine 420', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 420);
      assert.strictEqual(res.description.toLowerCase(), 'medicine');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 3);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('61. parses "do din pehle swiggy 380"', () => {
      const res = parseVoiceExpense('do din pehle swiggy 380', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 380);
      assert.strictEqual(res.description.toLowerCase(), 'swiggy');
      const expected = new Date(REF_TIMESTAMP);
      expected.setDate(expected.getDate() - 2);
      assert.strictEqual(res.date, expected.getTime());
    });

    it('62. parses "today cab 320"', () => {
      const res = parseVoiceExpense('today cab 320', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 320);
      assert.strictEqual(res.description.toLowerCase(), 'cab');
      assert.strictEqual(res.date, REF_TIMESTAMP);
    });

    it('63. parses "aaj 200 chai" (Hindi today)', () => {
      const res = parseVoiceExpense('aaj 200 chai', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
      assert.strictEqual(res.date, REF_TIMESTAMP);
    });
  });

  // -------------------------------------------------------------------------
  // 9. Word Order Flexibility & Fillers
  // -------------------------------------------------------------------------
  describe('9. Word Orders and Preposition Fillers', () => {
    it('64. parses "chai ke liye 20 rupees" (connective filler)', () => {
      const res = parseVoiceExpense('chai ke liye 20 rupees', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 20);
      assert.strictEqual(res.description.toLowerCase(), 'chai');
    });

    it('65. parses "paid 500 for petrol" (English filler)', () => {
      const res = parseVoiceExpense('paid 500 for petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 500);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('66. parses "spent 1200 on clothes" (English filler)', () => {
      const res = parseVoiceExpense('spent 1200 on clothes', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1200);
      assert.strictEqual(res.description.toLowerCase(), 'clothes');
    });

    it('67. parses "auto ka 80 rupaye"', () => {
      const res = parseVoiceExpense('auto ka 80 rupaye', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 80);
      assert.strictEqual(res.description.toLowerCase(), 'auto');
    });

    it('68. parses "dmart me 350 diye"', () => {
      const res = parseVoiceExpense('dmart me 350 diye', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 350);
      assert.strictEqual(res.description.toLowerCase(), 'dmart');
    });

    it('69. parses "kal 150 chai and snacks"', () => {
      const res = parseVoiceExpense('kal 150 chai and snacks', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 150);
      assert.strictEqual(res.description.toLowerCase(), 'chai and snacks');
    });
  });

  // -------------------------------------------------------------------------
  // 10. English Number Words & Shorthand
  // -------------------------------------------------------------------------
  describe('10. English Number Words, Shorthand (5k) and Devanagari', () => {
    it('70. parses "three hundred fifty dmart"', () => {
      const res = parseVoiceExpense('three hundred fifty dmart', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 350);
      assert.strictEqual(res.description.toLowerCase(), 'dmart');
    });

    it('71. parses "one thousand petrol"', () => {
      const res = parseVoiceExpense('one thousand petrol', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1000);
      assert.strictEqual(res.description.toLowerCase(), 'petrol');
    });

    it('72. parses "one hundred and fifty snacks"', () => {
      const res = parseVoiceExpense('one hundred and fifty snacks', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 150);
      assert.strictEqual(res.description.toLowerCase(), 'snacks');
    });

    it('73. parses "5k shopping" (k shorthand)', () => {
      const res = parseVoiceExpense('5k shopping', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 5000);
      assert.strictEqual(res.description.toLowerCase(), 'shopping');
    });

    it('74. parses "2.5k sneakers" (decimal k shorthand)', () => {
      const res = parseVoiceExpense('2.5k sneakers', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 2500);
      assert.strictEqual(res.description.toLowerCase(), 'sneakers');
    });

    it('75. parses "1,500 flight ticket" (thousands comma)', () => {
      const res = parseVoiceExpense('1,500 flight ticket', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 1500);
      assert.strictEqual(res.description.toLowerCase(), 'flight ticket');
    });

    it('76. parses Devanagari digits "२०० चाय"', () => {
      const res = parseVoiceExpense('२०० चाय', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description, 'चाय');
    });

    it('77. parses Devanagari words "दो सौ रुपये पेट्रोल"', () => {
      const res = parseVoiceExpense('दो सौ रुपये पेट्रोल', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 200);
      assert.strictEqual(res.description, 'पेट्रोल');
    });
  });

  // -------------------------------------------------------------------------
  // 11. Edge Cases & Resilient Fallbacks
  // -------------------------------------------------------------------------
  describe('11. Edge Cases and Fallbacks', () => {
    it('78. handles empty string gracefully', () => {
      const res = parseVoiceExpense('', REF_TIMESTAMP);
      assert.strictEqual(res.amount, null);
      assert.strictEqual(res.description, '');
    });

    it('79. handles whitespace only gracefully', () => {
      const res = parseVoiceExpense('   ', REF_TIMESTAMP);
      assert.strictEqual(res.amount, null);
      assert.strictEqual(res.description, '');
    });

    it('80. handles number only (e.g. "500")', () => {
      const res = parseVoiceExpense('500', REF_TIMESTAMP);
      assert.strictEqual(res.amount, 500);
      assert.strictEqual(res.description, 'Expense');
    });

    it('81. handles description only (e.g. "coffee")', () => {
      const res = parseVoiceExpense('coffee', REF_TIMESTAMP);
      assert.strictEqual(res.amount, null);
      assert.strictEqual(res.description.toLowerCase(), 'coffee');
    });

    it('82. infers Category for "chai" as Coffee or Food', () => {
      const res = parseVoiceExpense('200 chai', REF_TIMESTAMP);
      assert.ok(res.category === 'Food' || res.category === 'Coffee');
    });

    it('83. infers Category for "petrol" as Transport', () => {
      const res = parseVoiceExpense('1000 petrol', REF_TIMESTAMP);
      assert.strictEqual(res.category, 'Transport');
    });

    it('84. infers Category for "dmart" as Shopping', () => {
      const res = parseVoiceExpense('350 dmart', REF_TIMESTAMP);
      assert.strictEqual(res.category, 'Shopping');
    });
  });
});
