/**
 * SpendSense v2 - Quick-Add Smart Categorizer
 * Auto-resolves category IDs from expense notes when not explicitly tagged.
 */

interface CategoryKeywordRule {
  id: string;
  keywords: string[];
}

const CATEGORY_RULES: CategoryKeywordRule[] = [
  {
    id: 'cat_coffee',
    keywords: [
      'coffee', 'starbucks', 'cafe', 'espresso', 'cappuccino', 'latte', 'ccd',
      'cold coffee', 'frappe', 'mocha', 'americano', 'brew',
    ],
  },
  {
    id: 'cat_food',
    keywords: [
      'chai', 'tea', 'samosa', 'lunch', 'dinner', 'breakfast', 'food', 'snack', 'snacks',
      'dosa', 'pizza', 'burger', 'biryani', 'zomato', 'swiggy', 'restaurant',
      'mess', 'canteen', 'maggi', 'khana', 'nashta', 'sabzi', 'roti', 'sweets',
      'ice cream', 'cake', 'biscuit', 'panipuri', 'chaat', 'sandwich', 'drinks',
      'meal', 'eating', 'thali', 'kfc', 'mcdonalds', 'subway', 'dominos', 'bhelpuri',
    ],
  },
  {
    id: 'cat_transport',
    keywords: [
      'auto', 'cab', 'uber', 'ola', 'rapido', 'taxi', 'metro', 'bus', 'train',
      'petrol', 'diesel', 'fuel', 'toll', 'parking', 'rikshaw', 'rickshaw',
      'bike', 'flight', 'railway', 'fare', 'ticket', 'travel', 'gasoline', 'cng',
    ],
  },
  {
    id: 'cat_shopping',
    keywords: [
      'dmart', 'amazon', 'flipkart', 'myntra', 'clothes', 'shoes', 'shirt',
      'pants', 'jacket', 'mall', 'grocery', 'groceries', 'rashan', 'shopping',
      'jeans', 'tshirt', 'supermarket', 'blinkit', 'zepto', 'instamart',
    ],
  },
  {
    id: 'cat_study',
    keywords: [
      'book', 'books', 'study', 'tuition', 'course', 'exam', 'stationery',
      'notes', 'pen', 'pencil', 'print', 'xerox', 'photocopy', 'college',
      'school', 'fees', 'udemy', 'coursera', 'notebook', 'register',
    ],
  },
  {
    id: 'cat_health',
    keywords: [
      'doctor', 'med', 'meds', 'medicine', 'pharmacy', 'clinic', 'hospital',
      'test', 'blood', 'dental', 'health', 'pharma', 'apollo', 'tablet', 'syrup',
      'checkup', 'bandage', 'eye test', 'physio',
    ],
  },
  {
    id: 'cat_entertainment',
    keywords: [
      'movie', 'cinema', 'theatre', 'theater', 'netflix', 'prime', 'hotstar',
      'spotify', 'game', 'gaming', 'steam', 'concert', 'party', 'outing', 'pvr', 'inox',
    ],
  },
  {
    id: 'cat_utilities',
    keywords: [
      'electricity', 'water', 'gas', 'bill', 'wifi', 'broadband', 'internet',
      'maid', 'maintenance', 'cylinder', 'lpg', 'current bill', 'power',
    ],
  },
  {
    id: 'cat_rent',
    keywords: [
      'rent', 'flat', 'pg', 'room', 'deposit', 'house rent', 'flat rent',
    ],
  },
  {
    id: 'cat_gym',
    keywords: [
      'gym', 'fitness', 'protein', 'creatine', 'workout', 'trainer', 'membership',
      'dumbbells', 'cult', 'gold gym',
    ],
  },
  {
    id: 'cat_recharge',
    keywords: [
      'recharge', 'jio', 'airtel', 'vi', 'vodafone', 'bsnl', 'prepaid', 'postpaid',
      'data pack', 'mobile recharge',
    ],
  },
];

/**
 * Categorizes an expense note based on keyword heuristics.
 * Returns default 'cat_other' if no keyword matches.
 */
export function categorizeNote(note?: string | null): string {
  if (!note || typeof note !== 'string') {
    return 'cat_other';
  }

  const normalized = note.toLowerCase().trim();
  if (!normalized) {
    return 'cat_other';
  }

  for (const rule of CATEGORY_RULES) {
    for (const kw of rule.keywords) {
      // Check word boundary or substring match
      const regex = new RegExp(`(^|\\b|\\s)${kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\b|\\s|$)`, 'i');
      if (regex.test(normalized)) {
        return rule.id;
      }
    }
  }

  return 'cat_other';
}
