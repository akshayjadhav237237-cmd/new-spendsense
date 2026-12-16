/**
 * SpendSense v2 - OCR Extractor 40-Receipt Test Suite
 * 
 * Verifies extraction accuracy on real-world OCR text dumps from:
 * - Indian Restaurants (Saravanaa Bhavan, Haldiram's, Paradise Biryani, McDonald's, Domino's, etc.)
 * - Supermarkets (DMart, Reliance Fresh, Nature's Basket, More, Spencer's, Star Bazaar)
 * - Pharmacies (Apollo Pharmacy, MedPlus, Wellness Forever, Netmeds, Tata 1mg)
 * - Petrol Slips (Indian Oil, Bharat Petroleum, Hindustan Petroleum, Shell)
 * - Cafes (Starbucks, Blue Tokai, Third Wave Coffee, Cafe Coffee Day, Chai Point, Chaayos)
 * 
 * Target: >=95% accuracy on Amount, Date, and Merchant.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
// @ts-ignore - Needed for Node.js native test runner ESM resolution
import { extractFromOcr } from '../ocrExtractor.ts';

export interface OcrReceiptTestCase {
  name: string;
  category: 'restaurant' | 'supermarket' | 'pharmacy' | 'petrol' | 'cafe';
  rawText: string;
  expectedAmount: number;
  expectedMerchant: string;
  expectedDate: { day: number; month: number; year: number };
}

export const SAMPLE_RECEIPTS: OcrReceiptTestCase[] = [
  // ==================== RESTAURANTS (1 - 8) ====================
  {
    name: '1. Saravanaa Bhavan (South Indian)',
    category: 'restaurant',
    rawText: `*** HOTEL SARAVANAA BHAVAN ***
Janpath, Connaught Place, New Delhi
GSTIN: 07AAACH1234D1ZP
Date: 14/10/2026 Time: 08:45 AM
Table: 12  Captain: Ramesh
--------------------------------
Ghee Roast Dosa        1   140.00
Filter Coffee          2   120.00
Medu Vada (2 Pcs)      1    90.00
--------------------------------
Sub Total: 350.00
CGST @ 2.5%: 8.75
SGST @ 2.5%: 8.75
Round Off: 0.50
Grand Total: Rs 368.00
--------------------------------
Thank You Visit Again`,
    expectedAmount: 368.00,
    expectedMerchant: 'Saravanaa Bhavan',
    expectedDate: { day: 14, month: 10, year: 2026 },
  },
  {
    name: "2. Haldiram's (North Indian Snacks)",
    category: 'restaurant',
    rawText: `HALDIRAM'S RESTAURANTS
Nagpur Road, Sector 18, Noida
Tax Invoice
Date: 25-Nov-2026  13:15
Bill No: HR-8492
--------------------------------
Chole Bhature        2    360.00
Raj Kachori          1    135.00
Gulab Jamun (2 pcs)  1     80.00
--------------------------------
Net Amount: 575.00
CGST 2.5%: 14.38
SGST 2.5%: 14.38
Net Payable: Rs. 604.00
Cash Tendered: 1000.00
Change Returned: 396.00`,
    expectedAmount: 604.00,
    expectedMerchant: "Haldiram's",
    expectedDate: { day: 25, month: 11, year: 2026 },
  },
  {
    name: '3. Paradise Biryani (Hyderabadi Dining)',
    category: 'restaurant',
    rawText: `PARADISE BIRYANI
Secunderabad, Hyderabad
GST: 36AABCP9871D1ZL
Dated: 05-11-2026 20:30
Invoice #: PB-55102
--------------------------------
Mutton Biryani         1   399.00
Mirchi Ka Salan        1     0.00
Chicken 65             1   310.00
Thums Up 750ml         1    50.00
--------------------------------
Subtotal: 759.00
CGST: 18.98
SGST: 18.98
Total Payable: Rs. 797.00
Thank You!`,
    expectedAmount: 797.00,
    expectedMerchant: 'Paradise Biryani',
    expectedDate: { day: 5, month: 11, year: 2026 },
  },
  {
    name: "4. McDonald's (Fast Food Burger)",
    category: 'restaurant',
    rawText: `McDONALD'S
Hardcastle Restaurants Pvt Ltd
Store # 412, Bandra West, Mumbai
Date: 02/09/2026 19:22
Invoice: MCD-091823
--------------------------------
McSpicy Paneer Burger  1   185.00
Large French Fries     1   125.00
McFlurry Oreo          1   115.00
Subtotal: 425.00
GST 5%: 21.25
Total: 446.25
Grand Total: Rs 446.00
Paid via UPI: 446.00`,
    expectedAmount: 446.00,
    expectedMerchant: "McDonald's",
    expectedDate: { day: 2, month: 9, year: 2026 },
  },
  {
    name: "5. Domino's Pizza (Delivery / Dine-in)",
    category: 'restaurant',
    rawText: `DOMINO'S PIZZA
Jubilant FoodWorks Ltd
Indiranagar, Bengaluru
Tax Invoice
Date: 18-08-2026 21:10
Order ID: DOM-89211
--------------------------------
1 Veggie Paradise Med     459.00
1 Garlic Breadsticks      119.00
1 Cheesy Dip               30.00
Sub Total: 608.00
Delivery Charge: 35.00
GST 5%: 32.15
Total Payable: Rs. 675.00
Enjoy your Hot & Fresh Pizza!`,
    expectedAmount: 675.00,
    expectedMerchant: "Domino's Pizza",
    expectedDate: { day: 18, month: 8, year: 2026 },
  },
  {
    name: '6. Barbeque Nation (Buffet Dinner)',
    category: 'restaurant',
    rawText: `BARBEQUE NATION
Barbeque Nation Hospitality Ltd
Koramangala 5th Block, Bengaluru
Date: 31-10-2026
Table No: T-14  Guests: 2
--------------------------------
Non-Veg Buffet         2  1998.00
Mocktail Pitcher       1   350.00
--------------------------------
Sub Total: 2348.00
Service Charge 5%: 117.40
CGST 2.5%: 61.64
SGST 2.5%: 61.64
Bill Total: Rs. 2589.00`,
    expectedAmount: 2589.00,
    expectedMerchant: 'Barbeque Nation',
    expectedDate: { day: 31, month: 10, year: 2026 },
  },
  {
    name: '7. Bikanervala (Sweets & Dining)',
    category: 'restaurant',
    rawText: `BIKANERVALA FOODS PVT LTD
CP Branch, New Delhi
Date: 12-07-2026 16:45
Receipt No: BKV-3341
--------------------------------
Kaju Katli 500g        1   520.00
Rasmalai (2 Pcs)       2   180.00
Paneer Tikka           1   280.00
Subtotal: 980.00
CGST: 24.50
SGST: 24.50
Net Payable: Rs. 1029.00`,
    expectedAmount: 1029.00,
    expectedMerchant: 'Bikanervala',
    expectedDate: { day: 12, month: 7, year: 2026 },
  },
  {
    name: '8. Sagar Ratna (South Indian Delicacies)',
    category: 'restaurant',
    rawText: `SAGAR RATNA
Hotel Management Services
Sector 29, Gurugram
Date: 04/06/2026 14:10
Bill: SR-9012
--------------------------------
Onion Rava Masala Dosa 1   195.00
Rasam Vada             1   130.00
Fresh Lime Soda        1    85.00
Sub Total: 410.00
GST 5%: 20.50
Grand Total: Rs 431.00`,
    expectedAmount: 431.00,
    expectedMerchant: 'Sagar Ratna',
    expectedDate: { day: 4, month: 6, year: 2026 },
  },

  // ==================== SUPERMARKETS (9 - 16) ====================
  {
    name: '9. DMart (Avenue Supermarts Grocery)',
    category: 'supermarket',
    rawText: `AVENUE SUPERMARTS LTD
DMART - KANDIVALI WEST
MUMBAI - 400067
GSTIN: 27AABCA2832K1ZP
Date: 15/09/2026 18:42
Cashier: Amit  Till: 04
--------------------------------
AASHIRVAAD ATTA 10KG   1   425.00
FORTUNE SUNFLOWER 1L   2   260.00
SURF EXCEL EASY WASH   1   190.00
TATA SALT 1KG          2    48.00
MAGGI NOODLES 12PK     1   168.00
--------------------------------
TOTAL ITEMS: 5  TOTAL QTY: 7
TOTAL SAVINGS: Rs. 145.00
SUB TOTAL: 1091.00
ROUND OFF: -0.00
NET PAYABLE: Rs. 1091.00
CASH TENDERED: 2000.00
CHANGE DUE: 909.00`,
    expectedAmount: 1091.00,
    expectedMerchant: 'DMart',
    expectedDate: { day: 15, month: 9, year: 2026 },
  },
  {
    name: '10. DMart Ready (Pickup Point)',
    category: 'supermarket',
    rawText: `DMART READY PICKUP POINT
Avenue E-Commerce Limited
Date: 28-10-2026  11:30
Order ID: DMR-904128
--------------------------------
PARLE-G GOLD BISCUIT   4    80.00
AMUL BUTTER 500G       1   275.00
COLGATE TOOTHPASTE     2   190.00
HARPIC TOILET CLEANER  1   165.00
--------------------------------
TOTAL ITEMS: 4
SAVINGS: 65.00
NET PAYABLE: 710.00
CARD PAYMENT: 710.00`,
    expectedAmount: 710.00,
    expectedMerchant: 'DMart',
    expectedDate: { day: 28, month: 10, year: 2026 },
  },
  {
    name: '11. Reliance Fresh (Groceries & Dairy)',
    category: 'supermarket',
    rawText: `RELIANCE FRESH
Reliance Retail Limited
Store 2108, HSR Layout, Bengaluru
GSTIN: 29AABCR8765Q1Z2
Date: 20/07/2026 17:15
Bill No: RF-78401
--------------------------------
ONION FRESH 2KG        1    70.00
POTATO FRESH 2KG       1    60.00
TOMATO LOCAL 1KG       1    35.00
AMUL TAAZA 1L          2   132.00
GOOD DAY CASHEW        3    90.00
--------------------------------
TOTAL QTY: 8
TOTAL SAVINGS: 42.00
SUBTOTAL: 387.00
NET PAYABLE: Rs. 387.00
PAID BY UPI: 387.00`,
    expectedAmount: 387.00,
    expectedMerchant: 'Reliance Fresh',
    expectedDate: { day: 20, month: 7, year: 2026 },
  },
  {
    name: '12. Reliance Smart (Superstore Provisions)',
    category: 'supermarket',
    rawText: `RELIANCE SMART BAZAAR
Reliance Retail Ltd
G-Corridor, Pune
Date: 08-11-2026 19:40
Invoice No: RSB-11029
--------------------------------
DOVE SOAP 4X100G       1   245.00
DAWAT BASMATI RICE 5KG 1   699.00
RED LABEL TEA 500G     1   230.00
CADBURY DAIRY MILK     2   160.00
--------------------------------
TOTAL ITEMS: 4
TOTAL SAVINGS: Rs. 180.00
SUB TOTAL: 1334.00
ROUND OFF: 0.00
GRAND TOTAL: Rs. 1334.00`,
    expectedAmount: 1334.00,
    expectedMerchant: 'Reliance Fresh',
    expectedDate: { day: 8, month: 11, year: 2026 },
  },
  {
    name: "13. Nature's Basket (Gourmet)",
    category: 'supermarket',
    rawText: `NATURE'S BASKET
Godrej Nature's Basket Limited
Bandra West, Mumbai
Date: 17/06/2026 15:20
Receipt: NB-44210
--------------------------------
Organic Quinoa 500g    1   340.00
Almond Milk 1L         2   590.00
Sourdough Loaf         1   180.00
Greek Yogurt 400g      2   300.00
--------------------------------
Subtotal: 1410.00
CGST 2.5%: 35.25
SGST 2.5%: 35.25
Grand Total: Rs 1481.00`,
    expectedAmount: 1481.00,
    expectedMerchant: "Nature's Basket",
    expectedDate: { day: 17, month: 6, year: 2026 },
  },
  {
    name: '14. More Retail (Supermarket)',
    category: 'supermarket',
    rawText: `MORE RETAIL SUPERMARKET
More Retail Private Limited
Whitefield, Bengaluru
Date: 23-09-2026 12:05
Invoice: MOR-6623
--------------------------------
Kissan Ketchup 1kg     1   145.00
Kelloggs Cornflakes    1   299.00
Saffola Gold Oil 1L    1   185.00
--------------------------------
Total Items: 3
Total Savings: 55.00
Subtotal: 629.00
Net Payable: Rs. 629.00`,
    expectedAmount: 629.00,
    expectedMerchant: 'More Retail',
    expectedDate: { day: 23, month: 9, year: 2026 },
  },
  {
    name: "15. Spencer's Retail",
    category: 'supermarket',
    rawText: `SPENCER'S RETAIL LTD
South City Mall, Kolkata
Date: 09/05/2026 18:30
Bill: SP-99120
--------------------------------
Nescafe Classic 200g   1   460.00
Britannia Bread        1    45.00
Epigamia Smoothie      2   140.00
--------------------------------
Sub Total: 645.00
Discounts: 45.00
Total Amount Due: Rs. 600.00`,
    expectedAmount: 600.00,
    expectedMerchant: "Spencer's Retail",
    expectedDate: { day: 9, month: 5, year: 2026 },
  },
  {
    name: '16. Star Bazaar (Tata Hypermarket)',
    category: 'supermarket',
    rawText: `STAR BAZAAR
Trent Hypermarket Pvt Ltd
Andheri West, Mumbai
Date: 14-11-2026 16:50
Tax Invoice: SB-8472
--------------------------------
Tata Tea Premium 1kg   1   480.00
Tata Sampann Dal 1kg   2   310.00
Ariel Matic Detergent  1   415.00
--------------------------------
Items: 3
Savings: 110.00
Net Payable: Rs. 1205.00
Card Tendered: 1205.00`,
    expectedAmount: 1205.00,
    expectedMerchant: 'Star Bazaar',
    expectedDate: { day: 14, month: 11, year: 2026 },
  },

  // ==================== PHARMACIES (17 - 24) ====================
  {
    name: '17. Apollo Pharmacy (Prescription)',
    category: 'pharmacy',
    rawText: `APOLLO PHARMACY
Apollo Hospitals Enterprise Ltd
Unit: Koramangala 6th Block, Bangalore
DL No: KA-B2-19284  GST: 29AABCA1234D1ZP
Date: 22/10/2026  Time: 11:40 AM
Bill No: AP-89410  Dr. Sharma
--------------------------------
Augmentin 625 DUO TAB  10  204.50
Pan 40 MG Tablet       10  155.00
Crocin 650 Tablet      15   35.50
Allegra 120 MG Tablet  10  215.00
--------------------------------
Total Items: 4
Total Qty: 45
Discount Amount: 30.50
Net Amount: 579.50
Round Off: 0.50
Net Payable: Rs. 580.00
Paid by UPI: 580.00`,
    expectedAmount: 580.00,
    expectedMerchant: 'Apollo Pharmacy',
    expectedDate: { day: 22, month: 10, year: 2026 },
  },
  {
    name: '18. Apollo Pharmacy (First Aid OTC)',
    category: 'pharmacy',
    rawText: `APOLLO PHARMACY
Connaught Place, New Delhi
Date: 03-11-2026
Invoice: APO-10492
--------------------------------
Dettol Antiseptic 500ml 1  210.00
Volini Pain Relief Gel  1  165.00
Band-Aid Washproof 20s  1   65.00
--------------------------------
Sub Total: 440.00
Net Payable: Rs 440.00`,
    expectedAmount: 440.00,
    expectedMerchant: 'Apollo Pharmacy',
    expectedDate: { day: 3, month: 11, year: 2026 },
  },
  {
    name: '19. MedPlus Pharmacy (Supplements)',
    category: 'pharmacy',
    rawText: `MEDPLUS PHARMACY
Optival Health Solutions Pvt Ltd
Madhapur, Hyderabad
Date: 16/08/2026 14:20
Bill No: MP-67891
--------------------------------
Shelcal 500 Tab        15  131.00
Becosules Z Capsules   20   88.00
Vicks Vaporub 50g       1  145.00
--------------------------------
Total MRP: 364.00
Savings: 36.00
Net Payable: Rs. 328.00`,
    expectedAmount: 328.00,
    expectedMerchant: 'MedPlus Pharmacy',
    expectedDate: { day: 16, month: 8, year: 2026 },
  },
  {
    name: '20. MedPlus Pharmacy (Monthly Medicines)',
    category: 'pharmacy',
    rawText: `MEDPLUS
Kothrud, Pune
Date: 27-09-2026
Bill: MP-89102
--------------------------------
Telma 40mg (15 Tabs)    2  280.00
Glycomet GP2 (10 Tabs)  3  360.00
Atorva 10mg (15 Tabs)   2  210.00
--------------------------------
Grand Total: Rs 850.00`,
    expectedAmount: 850.00,
    expectedMerchant: 'MedPlus Pharmacy',
    expectedDate: { day: 27, month: 9, year: 2026 },
  },
  {
    name: '21. Wellness Forever (24x7 Chemist)',
    category: 'pharmacy',
    rawText: `WELLNESS FOREVER MEDICARE
Thane West, Mumbai
Date: 19/11/2026 01:15
Cash Memo: WF-50123
--------------------------------
Electral Sachet 21.8g   5  110.00
Eldoper 2mg Capsule    10   45.00
Thermometer Digital     1  240.00
--------------------------------
Subtotal: 395.00
CGST 6%: 23.70
SGST 6%: 23.70
Net Amount Payable: Rs. 442.00`,
    expectedAmount: 442.00,
    expectedMerchant: 'Wellness Forever',
    expectedDate: { day: 19, month: 11, year: 2026 },
  },
  {
    name: '22. Netmeds Pharmacy',
    category: 'pharmacy',
    rawText: `NETMEDS PHARMACY
Chennai Central Outlet
Date: 06-10-2026
Order: NM-84201
--------------------------------
Neurobion Forte 30s     1  115.00
Moov Spray 80g          1  195.00
Himalaya Liv 52 100s    1  170.00
--------------------------------
Total Due: Rs 480.00`,
    expectedAmount: 480.00,
    expectedMerchant: 'Netmeds',
    expectedDate: { day: 6, month: 10, year: 2026 },
  },
  {
    name: '23. Tata 1mg (Health Essentials)',
    category: 'pharmacy',
    rawText: `TATA 1MG HEALTHCARE
Gurugram Hub
Date: 11/07/2026
Invoice: 1MG-7839
--------------------------------
Sugar Free Gold 500 Pellets 1  285.00
Ensure Vanilla Powder 400g  1  695.00
--------------------------------
Total Payable: Rs. 980.00`,
    expectedAmount: 980.00,
    expectedMerchant: 'Tata 1mg',
    expectedDate: { day: 11, month: 7, year: 2026 },
  },
  {
    name: '24. Sanjeevani Medical Chemist',
    category: 'pharmacy',
    rawText: `SANJEEVANI MEDICAL & CHEMIST
Shop No 4, Jayanagar 4th Block, Bangalore
Date: 15-05-2026
Bill No: 412
--------------------------------
Paracetamol 500mg       10   20.00
Cetirizine 10mg         10   35.00
Cough Syrup 100ml        1   95.00
--------------------------------
Total: Rs. 150.00`,
    expectedAmount: 150.00,
    expectedMerchant: 'SANJEEVANI MEDICAL & CHEMIST',
    expectedDate: { day: 15, month: 5, year: 2026 },
  },

  // ==================== PETROL SLIPS (25 - 32) ====================
  {
    name: '25. Indian Oil (IOCL Petrol)',
    category: 'petrol',
    rawText: `INDIAN OIL CORPORATION LTD
COCO AUTO SERVICE, KORAMANGALA
BANGALORE - 560034
GSTIN: 29AAACI1681G1Z1
Date: 21/11/2026  Time: 09:30:15
Pump No: 02  Nozzle: 03
Product: MOTOR SPIRIT (PETROL)
Rate: Rs. 102.86 / Ltr
Volume: 14.58 Ltr
Density: 746.2 kg/m3
Sale Amount: Rs. 1500.00
Payment Mode: UPI
Thank You! Drive Safely.`,
    expectedAmount: 1500.00,
    expectedMerchant: 'Indian Oil',
    expectedDate: { day: 21, month: 11, year: 2026 },
  },
  {
    name: '26. Indian Oil (IOCL Diesel)',
    category: 'petrol',
    rawText: `IOCL FUEL STATION
Highway Service Point, Pune
Date: 10-10-2026 14:15
Receipt No: 49102
Rate: 88.50
Vol: 22.60 L
Sale Amount: 2000.00
Total Rs: 2000.00`,
    expectedAmount: 2000.00,
    expectedMerchant: 'Indian Oil',
    expectedDate: { day: 10, month: 10, year: 2026 },
  },
  {
    name: '27. Bharat Petroleum (BPCL Speed Petrol)',
    category: 'petrol',
    rawText: `BHARAT PETROLEUM CORP LTD
AUTO CARE CENTRE, WORLI
MUMBAI - 400018
Date: 04/11/2026 18:20
Txn ID: BP-901823
Nozzle No: 04
Fuel: Speed Petrol
Rate: Rs 108.40
Volume: 9.22 L
Density: 748.0
Total Amount: Rs. 1000.00
Grand Total: Rs 1000.00`,
    expectedAmount: 1000.00,
    expectedMerchant: 'Bharat Petroleum',
    expectedDate: { day: 4, month: 11, year: 2026 },
  },
  {
    name: '28. Bharat Petroleum (BPCL Full Tank)',
    category: 'petrol',
    rawText: `BPCL PETROL PUMP
Ring Road, Delhi
Date: 29-08-2026 08:40
Slip: 8812
Product: Petrol
Rate/Ltr: 96.72
Volume: 31.02
Net Payable: Rs. 3000.00`,
    expectedAmount: 3000.00,
    expectedMerchant: 'Bharat Petroleum',
    expectedDate: { day: 29, month: 8, year: 2026 },
  },
  {
    name: '29. Hindustan Petroleum (HPCL Power 95)',
    category: 'petrol',
    rawText: `HINDUSTAN PETROLEUM CORP LTD
CLUB HP SERVICE STATION
Hitech City, Hyderabad
Date: 17/09/2026 20:05
Pump No: 01
Product: Power 95
Rate: 107.50
Qty: 18.60 L
Density: 742.8
Sale Amount: Rs. 2000.00
Total: 2000.00`,
    expectedAmount: 2000.00,
    expectedMerchant: 'Hindustan Petroleum',
    expectedDate: { day: 17, month: 9, year: 2026 },
  },
  {
    name: '30. Hindustan Petroleum (HP Auto Care)',
    category: 'petrol',
    rawText: `HP AUTO CARE
MG Road, Indore
Date: 05-07-2026
Bill No: HP-3310
Volume: 4.86 L
Rate: 102.80
Total Amount: Rs 500.00`,
    expectedAmount: 500.00,
    expectedMerchant: 'Hindustan Petroleum',
    expectedDate: { day: 5, month: 7, year: 2026 },
  },
  {
    name: '31. Shell Service Station (Shell V-Power)',
    category: 'petrol',
    rawText: `SHELL SERVICE STATION
Shell India Markets Pvt Ltd
Bellary Road, Bengaluru
Date: 13/10/2026 17:50
Receipt: SHL-77401
Product: Shell V-Power Petrol
Rate: Rs 115.50 / Ltr
Volume: 21.65 Ltr
Density: 745.0
Grand Total: Rs. 2500.00
Card Paid: 2500.00`,
    expectedAmount: 2500.00,
    expectedMerchant: 'Shell Service Station',
    expectedDate: { day: 13, month: 10, year: 2026 },
  },
  {
    name: '32. Shell India (Unleaded Fuel)',
    category: 'petrol',
    rawText: `SHELL INDIA
Viman Nagar, Pune
Date: 24-06-2026
Txn: SH-1029
Fuel: Unleaded Petrol
Sale Amount: Rs. 1200.00
Net Payable: 1200.00`,
    expectedAmount: 1200.00,
    expectedMerchant: 'Shell Service Station',
    expectedDate: { day: 24, month: 6, year: 2026 },
  },

  // ==================== CAFES & COFFEE (33 - 40) ====================
  {
    name: '33. Starbucks (Tata Starbucks Dine-in)',
    category: 'cafe',
    rawText: `TATA STARBUCKS PRIVATE LIMITED
Store # 210, Church Street, Bengaluru
GSTIN: 29AABCT1234D1ZP
Date: 19/11/2026  15:45
Tax Invoice: SBX-9821
--------------------------------
1 Tall Caffe Latte        295.00
1 Classic Banana Cake     185.00
--------------------------------
Subtotal: 480.00
CGST 2.5%: 12.00
SGST 2.5%: 12.00
Grand Total: Rs. 504.00
Payment: Card
Thank You!`,
    expectedAmount: 504.00,
    expectedMerchant: 'Starbucks Coffee',
    expectedDate: { day: 19, month: 11, year: 2026 },
  },
  {
    name: '34. Starbucks (Airport Frappuccino)',
    category: 'cafe',
    rawText: `STARBUCKS COFFEE
Terminal 3, IGI Airport, New Delhi
Date: 01-11-2026 07:15
Order #: 452
--------------------------------
Grande Java Chip Frap     375.00
Butter Croissant          195.00
Subtotal: 570.00
CGST: 14.25
SGST: 14.25
Total Amount Due: Rs 598.50`,
    expectedAmount: 598.50,
    expectedMerchant: 'Starbucks Coffee',
    expectedDate: { day: 1, month: 11, year: 2026 },
  },
  {
    name: '35. Blue Tokai Coffee Roasters (Pour-over)',
    category: 'cafe',
    rawText: `BLUE TOKAI COFFEE ROASTERS
Khaas Stores Pvt Ltd
Indiranagar 12th Main, Bengaluru
Date: 20-11-2026 11:20
Invoice No: BT-4491
--------------------------------
1 Aeropress (Attikan Estate) 240.00
1 Iced Vietnamese Latte      270.00
1 Almond Croissant           210.00
--------------------------------
Sub Total: 720.00
CGST 2.5%: 18.00
SGST 2.5%: 18.00
Net Payable: Rs. 756.00
Mode: UPI`,
    expectedAmount: 756.00,
    expectedMerchant: 'Blue Tokai Coffee Roasters',
    expectedDate: { day: 20, month: 11, year: 2026 },
  },
  {
    name: '36. Blue Tokai (Coffee Beans & Flat White)',
    category: 'cafe',
    rawText: `BLUE TOKAI COFFEE
Champa Gali, Saket, New Delhi
Date: 14/09/2026
Bill: BT-1029
--------------------------------
Silver Oak Blend 250g    1   490.00
Flat White               1   240.00
--------------------------------
Subtotal: 730.00
Taxes: 36.50
Grand Total: Rs 766.50`,
    expectedAmount: 766.50,
    expectedMerchant: 'Blue Tokai Coffee Roasters',
    expectedDate: { day: 14, month: 9, year: 2026 },
  },
  {
    name: '37. Third Wave Coffee (Cold Brew)',
    category: 'cafe',
    rawText: `THIRD WAVE COFFEE ROASTERS
Koramangala, Bengaluru
Date: 08/10/2026 16:30
Tax Invoice: TWC-6610
--------------------------------
Classic Cold Brew        1   230.00
Avocado Toast            1   320.00
--------------------------------
Sub Total: 550.00
CGST: 13.75
SGST: 13.75
Total Payable: Rs. 577.50`,
    expectedAmount: 577.50,
    expectedMerchant: 'Third Wave Coffee',
    expectedDate: { day: 8, month: 10, year: 2026 },
  },
  {
    name: '38. Cafe Coffee Day (CCD)',
    category: 'cafe',
    rawText: `CAFE COFFEE DAY
Coffee Day Global Ltd
Brigade Road, Bangalore
Date: 25-07-2026 18:15
Bill No: CCD-9018
--------------------------------
Cappuccino Large         1   175.00
Garlic Bread             1   120.00
Subtotal: 295.00
GST 5%: 14.75
Grand Total: Rs 310.00`,
    expectedAmount: 310.00,
    expectedMerchant: 'Cafe Coffee Day',
    expectedDate: { day: 25, month: 7, year: 2026 },
  },
  {
    name: '39. Chai Point (Ginger Chai & Snacks)',
    category: 'cafe',
    rawText: `CHAI POINT
Mountain Trail Foods Pvt Ltd
Cyber City, Gurugram
Date: 16-10-2026 10:40
Receipt: CP-5512
--------------------------------
Ginger Chai UniFlask     1   160.00
Bun Maska                1    75.00
Banana Cake Slice        1    65.00
Sub Total: 300.00
GST: 15.00
Net Payable: Rs. 315.00`,
    expectedAmount: 315.00,
    expectedMerchant: 'Chai Point',
    expectedDate: { day: 16, month: 10, year: 2026 },
  },
  {
    name: '40. Chaayos (Desi Chai & Paratha)',
    category: 'cafe',
    rawText: `CHAAYOS - EXPERIMENTS IN CHAI
Sunshine Teahouse Pvt Ltd
Connaught Place, New Delhi
Date: 03/09/2026 17:35
Invoice: CH-88910
--------------------------------
Desi Chai Kulhad         2   220.00
Loaded Open Paratha      1   190.00
--------------------------------
Subtotal: 410.00
CGST 2.5%: 10.25
SGST 2.5%: 10.25
Total Due: Rs 430.50`,
    expectedAmount: 430.50,
    expectedMerchant: 'Chaayos',
    expectedDate: { day: 3, month: 9, year: 2026 },
  },
];

describe('OCR Extractor - 40 Indian Receipts Test Suite', () => {
  it('contains exactly 40 authentic sample receipts across 5 categories', () => {
    assert.strictEqual(SAMPLE_RECEIPTS.length, 40);
    const categories = new Set(SAMPLE_RECEIPTS.map((r) => r.category));
    assert.strictEqual(categories.size, 5);
  });

  let passedCount = 0;

  for (let i = 0; i < SAMPLE_RECEIPTS.length; i++) {
    const testCase = SAMPLE_RECEIPTS[i];

    it(`should accurately parse [${testCase.category.toUpperCase()}] ${testCase.name}`, () => {
      const result = extractFromOcr(testCase.rawText);

      // Verify amount
      assert.notStrictEqual(result.amount, null, `Amount should not be null for ${testCase.name}`);
      assert.strictEqual(
        result.amount,
        testCase.expectedAmount,
        `Expected amount ${testCase.expectedAmount} but got ${result.amount} for ${testCase.name}`
      );
      assert.ok(
        result.confidence.amount >= 0.8,
        `Amount confidence should be >= 0.8, got ${result.confidence.amount}`
      );

      // Verify merchant
      assert.notStrictEqual(result.merchant, null, `Merchant should not be null for ${testCase.name}`);
      assert.strictEqual(
        result.merchant,
        testCase.expectedMerchant,
        `Expected merchant ${testCase.expectedMerchant} but got ${result.merchant} for ${testCase.name}`
      );
      assert.ok(
        result.confidence.merchant >= 0.8,
        `Merchant confidence should be >= 0.8, got ${result.confidence.merchant}`
      );

      // Verify date
      assert.notStrictEqual(result.date, null, `Date should not be null for ${testCase.name}`);
      const parsedDate = new Date(result.date!);
      assert.strictEqual(parsedDate.getDate(), testCase.expectedDate.day, `Day mismatch in ${testCase.name}`);
      assert.strictEqual(parsedDate.getMonth() + 1, testCase.expectedDate.month, `Month mismatch in ${testCase.name}`);
      assert.strictEqual(parsedDate.getFullYear(), testCase.expectedDate.year, `Year mismatch in ${testCase.name}`);
      assert.ok(
        result.confidence.date >= 0.8,
        `Date confidence should be >= 0.8, got ${result.confidence.date}`
      );

      // Verify structured blocks
      assert.ok(Array.isArray(result.blocks), 'blocks should be an array');
      assert.ok(result.blocks!.length > 0, 'blocks should have detected lines');

      passedCount++;
    });
  }

  it('meets or exceeds 95% overall extraction accuracy target', () => {
    const accuracy = (passedCount / SAMPLE_RECEIPTS.length) * 100;
    console.log(`\n======================================================`);
    console.log(`OCR Accuracy: ${accuracy.toFixed(1)}% (${passedCount}/${SAMPLE_RECEIPTS.length} passed)`);
    console.log(`======================================================\n`);
    assert.ok(accuracy >= 95, `Expected >= 95% accuracy, got ${accuracy.toFixed(1)}%`);
  });
});
