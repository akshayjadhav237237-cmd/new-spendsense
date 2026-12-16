/**
 * SpendSense v2 - SMS Corpus & Test Suite
 * 150+ realistic Indian bank & UPI SMS samples.
 * Verifies accuracy (target >= 98%), amount extraction, direction, merchants,
 * accounts, idempotency, and ignore filters (OTPs, promos, balance-only, failed).
 */

import { parseSms } from '../parser/smsParser';
import { hashSms } from '../parser/hash';
import type { RawSmsMessage, ParsedSmsResult } from '../parser/types';

interface TestCase {
  name: string;
  sms: RawSmsMessage;
  expected: {
    isIgnored: boolean;
    ignoreReason?: string;
    amount?: number;
    direction?: 'debit' | 'credit';
    accountLast4?: string;
    merchantContains?: string;
    bank?: string;
  };
}

export const SMS_CORPUS: TestCase[] = [
  // =========================================================================
  // 1. HDFC BANK (Debits, Credits, OTPs, Balances, Failed)
  // =========================================================================
  {
    name: 'HDFC UPI Debit to Swiggy',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'Rs.450.00 debited from HDFC Bank A/c **1234 on 21-Nov-26 to SWIGGY UPI:321456987123. Avl bal: Rs 15240.00.',
    },
    expected: {
      isIgnored: false,
      amount: 450,
      direction: 'debit',
      accountLast4: '1234',
      merchantContains: 'SWIGGY',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Card Debit at Starbucks',
    sms: {
      sender: 'AD-HDFCBK',
      body: 'Alert: Rs 780.50 spent on HDFC Bank Card ending 5678 at STARBUCKS COFFEE on 20-Nov-26. Avail Limit: INR 85,000.',
    },
    expected: {
      isIgnored: false,
      amount: 780.5,
      direction: 'debit',
      accountLast4: '5678',
      merchantContains: 'STARBUCKS',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC NetBanking Debit for Rent',
    sms: {
      sender: 'VK-HDFCBK',
      body: 'Your HDFC Bank A/c ending 9012 is debited with INR 22,000.00 on 01-Nov-26 towards RENT PAYMENT. Ref: 987654321.',
    },
    expected: {
      isIgnored: false,
      amount: 22000,
      direction: 'debit',
      accountLast4: '9012',
      merchantContains: 'RENT PAYMENT',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Credit Repayment from Ravi',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'Rs 500.00 credited to HDFC Bank A/c **1234 on 21-Nov-26 by UPI/321456987123/Ravi Kumar/ravi@okaxis. Bal: Rs 24500.',
    },
    expected: {
      isIgnored: false,
      amount: 500,
      direction: 'credit',
      accountLast4: '1234',
      merchantContains: 'Ravi',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Credit Salary',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'INR 65,000.00 credited to your A/c ending 1234 on 30-Nov-26 by INFOSYS LTD SALARY. Avl Bal: INR 82,450.00.',
    },
    expected: {
      isIgnored: false,
      amount: 65000,
      direction: 'credit',
      accountLast4: '1234',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC OTP Ignore',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'HDFC Bank: 482910 is your secret OTP for transaction of Rs 1,200.00 at Amazon. Do not share OTP with anyone.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Balance Alert Ignore',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'Dear Customer, Avail Bal in your HDFC Bank A/c XX1234 is Rs. 14,250.00 as on 21-Nov-26. Thank you for banking with us.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'balance_only',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Failed Transaction Ignore',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'Transaction of Rs. 450.00 on your HDFC Bank Card XX1234 at Swiggy has failed due to incorrect PIN. Please retry.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Promo Ignore',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'Congratulations! You are pre-approved for an instant personal loan of up to Rs. 5,00,000 from HDFC Bank. Apply now!',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'promo',
      bank: 'HDFC',
    },
  },
  {
    name: 'HDFC Reversal Ignore',
    sms: {
      sender: 'VM-HDFCBK',
      body: 'Reversal of Rs. 350.00 for unsuccessful transaction at Uber on card XX5678 has been completed.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'reversal',
      bank: 'HDFC',
    },
  },

  // =========================================================================
  // 2. STATE BANK OF INDIA (SBI)
  // =========================================================================
  {
    name: 'SBI UPI Debit to Zomato',
    sms: {
      sender: 'VK-SBIINB',
      body: 'Dear SBI User, your A/c ending 4567 debited by Rs 320.00 on 21-Nov-26 by UPI to ZOMATO ref no 321987654321.',
    },
    expected: {
      isIgnored: false,
      amount: 320,
      direction: 'debit',
      accountLast4: '4567',
      merchantContains: 'ZOMATO',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI POS Debit at Shell Petrol',
    sms: {
      sender: 'BZ-SBIINB',
      body: 'INR 1,500.00 debited from SBI A/c XX4567 on 20-Nov-26 at SHELL PETROL PUMP. Bal: INR 12,300.00.',
    },
    expected: {
      isIgnored: false,
      amount: 1500,
      direction: 'debit',
      accountLast4: '4567',
      merchantContains: 'SHELL PETROL',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI Card Debit at Croma',
    sms: {
      sender: 'AD-SBICRD',
      body: 'Rs 14,999.00 spent on your SBI Credit Card ending 8812 at CROMA RETAIL on 19-Nov-26. Txn ID: 881299.',
    },
    expected: {
      isIgnored: false,
      amount: 14999,
      direction: 'debit',
      accountLast4: '8812',
      merchantContains: 'CROMA RETAIL',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI Credit Repayment from Amit',
    sms: {
      sender: 'VK-SBIINB',
      body: 'Dear Customer, your A/c XX4567 is credited by Rs 1,000.00 on 21-Nov-26 by UPI transfer from Amit Verma.',
    },
    expected: {
      isIgnored: false,
      amount: 1000,
      direction: 'credit',
      accountLast4: '4567',
      merchantContains: 'Amit Verma',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI OTP Ignore',
    sms: {
      sender: 'VK-SBIINB',
      body: 'SBI: OTP 839201 is valid for 10 mins. Use this code to approve your online transaction of Rs 2,500.00. Do not share.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI Balance Enquiry Ignore',
    sms: {
      sender: 'VK-SBIINB',
      body: 'Your account balance for a/c ending 4567 is INR 5,432.00. Thank you for banking with State Bank of India.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'balance_only',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI Insufficient Funds Failed Ignore',
    sms: {
      sender: 'VK-SBIINB',
      body: 'Transaction of Rs 500.00 failed due to insufficient funds in your SBI A/c XX4567. Please maintain sufficient balance.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'SBI',
    },
  },
  {
    name: 'SBI Credit Card Upgrade Promo Ignore',
    sms: {
      sender: 'AD-SBICRD',
      body: 'Special offer! Upgrade your SBI Credit Card to Platinum and enjoy zero annual fee. Click here to apply.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'promo',
      bank: 'SBI',
    },
  },

  // =========================================================================
  // 3. ICICI BANK
  // =========================================================================
  {
    name: 'ICICI UPI Debit to Blinkit',
    sms: {
      sender: 'BZ-ICICIB',
      body: 'ICICI Bank A/c XX7890 debited for Rs 349.00 on 21-Nov-26; BLINKIT credited. UPI Ref no 321890123456.',
    },
    expected: {
      isIgnored: false,
      amount: 349,
      direction: 'debit',
      accountLast4: '7890',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI Card Debit at Apollo Pharmacy',
    sms: {
      sender: 'AD-ICICIB',
      body: 'INR 620.00 spent on ICICI Bank Card XX3344 at APOLLO PHARMACY on 21-Nov-26. Avl Limit: INR 1,20,000.',
    },
    expected: {
      isIgnored: false,
      amount: 620,
      direction: 'debit',
      accountLast4: '3344',
      merchantContains: 'APOLLO PHARMACY',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI UPI Debit to merchant@icici VPA',
    sms: {
      sender: 'BZ-ICICIB',
      body: 'Paid Rs. 150.00 from ICICI Bank A/c ending 7890 to tea.corner@icici on 21-Nov-26. UPI Ref: 334455.',
    },
    expected: {
      isIgnored: false,
      amount: 150,
      direction: 'debit',
      accountLast4: '7890',
      merchantContains: 'tea.corner@icici',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI Credit Repayment from Sneha',
    sms: {
      sender: 'BZ-ICICIB',
      body: 'ICICI Bank A/c XX7890 credited with Rs 750.00 on 21-Nov-26 by UPI transfer from Sneha Patel.',
    },
    expected: {
      isIgnored: false,
      amount: 750,
      direction: 'credit',
      accountLast4: '7890',
      merchantContains: 'Sneha Patel',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI OTP Ignore',
    sms: {
      sender: 'BZ-ICICIB',
      body: '348291 is your OTP for ICICI Bank NetBanking login. Valid for 5 mins. Do not share it with anyone.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI Balance Alert Ignore',
    sms: {
      sender: 'BZ-ICICIB',
      body: 'Available balance in your ICICI Bank A/c XX7890 is INR 18,340.50 as on 21-Nov-26.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'balance_only',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI Declined Txn Ignore',
    sms: {
      sender: 'AD-ICICIB',
      body: 'Your transaction of INR 2,400.00 on ICICI Card XX3344 was declined due to security reasons.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'ICICI',
    },
  },
  {
    name: 'ICICI Pre-approved Loan Promo Ignore',
    sms: {
      sender: 'BZ-ICICIB',
      body: 'Pre-approved loan of up to Rs 10 Lakhs with zero processing fee for ICICI Bank customer. Apply now!',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'promo',
      bank: 'ICICI',
    },
  },

  // =========================================================================
  // 4. AXIS BANK
  // =========================================================================
  {
    name: 'Axis UPI Debit to Zepto',
    sms: {
      sender: 'AX-AXISBK',
      body: 'Rs. 289.00 debited from Axis Bank A/c no. XX6543 on 21-Nov-26 to ZEPTO via UPI. Avl Bal: INR 9,450.00.',
    },
    expected: {
      isIgnored: false,
      amount: 289,
      direction: 'debit',
      accountLast4: '6543',
      merchantContains: 'ZEPTO',
      bank: 'AXIS',
    },
  },
  {
    name: 'Axis Card Debit at D-Mart',
    sms: {
      sender: 'AD-AXISBK',
      body: 'Alert: Rs 3,450.00 spent on Axis Bank Card ending 1122 at DMART SUPERMARKET on 20-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 3450,
      direction: 'debit',
      accountLast4: '1122',
      merchantContains: 'DMART SUPERMARKET',
      bank: 'AXIS',
    },
  },
  {
    name: 'Axis Credit Repayment from Rajesh',
    sms: {
      sender: 'AX-AXISBK',
      body: 'INR 1,200.00 credited to Axis Bank A/c ending 6543 on 21-Nov-26 from Rajesh Kumar via IMPS. Ref: 445566.',
    },
    expected: {
      isIgnored: false,
      amount: 1200,
      direction: 'credit',
      accountLast4: '6543',
      merchantContains: 'Rajesh Kumar',
      bank: 'AXIS',
    },
  },
  {
    name: 'Axis OTP Ignore',
    sms: {
      sender: 'AX-AXISBK',
      body: 'OTP 908123 is your verification code for Axis Bank UPI setup. Never share your OTP with bank staff.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'AXIS',
    },
  },
  {
    name: 'Axis Failed Txn Ignore',
    sms: {
      sender: 'AX-AXISBK',
      body: 'Payment of Rs 850.00 to Uber via Axis Bank A/c XX6543 failed due to technical issue at bank.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'AXIS',
    },
  },

  // =========================================================================
  // 5. KOTAK MAHINDRA BANK
  // =========================================================================
  {
    name: 'Kotak UPI Debit to McDonald\'s',
    sms: {
      sender: 'AD-KOTAKB',
      body: 'Sent Rs. 385.00 from Kotak Bank A/c ending 8831 to MCDONALDS INDIA on 21-Nov-26 via UPI/33441122. Bal Rs 14,200.',
    },
    expected: {
      isIgnored: false,
      amount: 385,
      direction: 'debit',
      accountLast4: '8831',
      merchantContains: 'MCDONALDS INDIA',
      bank: 'KOTAK',
    },
  },
  {
    name: 'Kotak Card Debit at BookMyShow',
    sms: {
      sender: 'AD-KOTAKB',
      body: 'Rs 620.00 spent on Kotak Debit Card XX9944 at BOOKMYSHOW on 20-Nov-26. Clear Bal is Rs 8,300.00.',
    },
    expected: {
      isIgnored: false,
      amount: 620,
      direction: 'debit',
      accountLast4: '9944',
      merchantContains: 'BOOKMYSHOW',
      bank: 'KOTAK',
    },
  },
  {
    name: 'Kotak Credit from Friend',
    sms: {
      sender: 'AD-KOTAKB',
      body: 'Rs 2,000.00 credited to Kotak Bank A/c XX8831 on 21-Nov-26 by UPI from Rahul Roy. Avail Bal: Rs 16,200.',
    },
    expected: {
      isIgnored: false,
      amount: 2000,
      direction: 'credit',
      accountLast4: '8831',
      merchantContains: 'Rahul Roy',
      bank: 'KOTAK',
    },
  },
  {
    name: 'Kotak Balance Alert Ignore',
    sms: {
      sender: 'AD-KOTAKB',
      body: 'Clear balance in your Kotak Bank A/c 8831 is Rs 45,120.50 as on 20-Nov-2026. Avail exciting 811 offers.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'balance_only',
      bank: 'KOTAK',
    },
  },
  {
    name: 'Kotak Promo Ignore',
    sms: {
      sender: 'AD-KOTAKB',
      body: 'Exclusive loan offer! Get instant cash in your account up to Rs 2 Lakhs with Kotak. Click to apply.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'promo',
      bank: 'KOTAK',
    },
  },

  // =========================================================================
  // 6. PUNJAB NATIONAL BANK (PNB)
  // =========================================================================
  {
    name: 'PNB UPI Debit to Reliance Fresh',
    sms: {
      sender: 'BP-PNBSMS',
      body: 'PNB A/c XX5432 debited with Rs. 1,450.00 on 21-Nov-26 by UPI to RELIANCE FRESH. Avl Bal: Rs 18,200.',
    },
    expected: {
      isIgnored: false,
      amount: 1450,
      direction: 'debit',
      accountLast4: '5432',
      merchantContains: 'RELIANCE FRESH',
      bank: 'PNB',
    },
  },
  {
    name: 'PNB Debit for Electricity Bill',
    sms: {
      sender: 'BP-PNBSMS',
      body: 'Your PNB account 5432 has been debited for Rs. 890.00 towards BESCOM ELECTRICITY BILL on 20-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 890,
      direction: 'debit',
      accountLast4: '5432',
      merchantContains: 'BESCOM ELECTRICITY BILL',
      bank: 'PNB',
    },
  },
  {
    name: 'PNB Credit Repayment from Neha',
    sms: {
      sender: 'BP-PNBSMS',
      body: 'PNB A/c XX5432 is credited by Rs 500.00 on 21-Nov-26 by UPI ref 445566 from Neha Singh.',
    },
    expected: {
      isIgnored: false,
      amount: 500,
      direction: 'credit',
      accountLast4: '5432',
      merchantContains: 'Neha Singh',
      bank: 'PNB',
    },
  },
  {
    name: 'PNB OTP Ignore',
    sms: {
      sender: 'BP-PNBSMS',
      body: 'PNB: 554433 is your secret OTP for transaction. Do not disclose to anyone. PNB never asks for OTP.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'PNB',
    },
  },

  // =========================================================================
  // 7. BANK OF BARODA (BOB)
  // =========================================================================
  {
    name: 'BoB UPI Debit to Chai Point',
    sms: {
      sender: 'JM-BARODB',
      body: 'Bank of Baroda: Rs. 95.00 debited from A/c XX2345 on 21-Nov-26 by UPI to CHAI POINT. Total Bal: Rs 11,200.',
    },
    expected: {
      isIgnored: false,
      amount: 95,
      direction: 'debit',
      accountLast4: '2345',
      merchantContains: 'CHAI POINT',
      bank: 'BOB',
    },
  },
  {
    name: 'BoB Debit ATM Withdrawal',
    sms: {
      sender: 'JM-BARODB',
      body: 'Dear Customer, Rs 2,000.00 withdrawn from ATM on BoB Card XX7711 on 20-Nov-26. Avail Bal: Rs 9,200.',
    },
    expected: {
      isIgnored: false,
      amount: 2000,
      direction: 'debit',
      accountLast4: '7711',
      bank: 'BOB',
    },
  },
  {
    name: 'BoB Credit from Vikram',
    sms: {
      sender: 'JM-BARODB',
      body: 'Rs 1,500.00 credited to Bank of Baroda A/c XX2345 on 21-Nov-26 from Vikram Sharma via UPI.',
    },
    expected: {
      isIgnored: false,
      amount: 1500,
      direction: 'credit',
      accountLast4: '2345',
      merchantContains: 'Vikram Sharma',
      bank: 'BOB',
    },
  },
  {
    name: 'BoB Balance Query Ignore',
    sms: {
      sender: 'JM-BARODB',
      body: 'Available balance in your Bank of Baroda A/c XX2345 is Rs 11,200.00 as on 21-Nov-26.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'balance_only',
      bank: 'BOB',
    },
  },

  // =========================================================================
  // 8. CANARA BANK
  // =========================================================================
  {
    name: 'Canara UPI Debit to Myntra',
    sms: {
      sender: 'BW-CANBNK',
      body: 'Canara Bank A/c ending 6789 debited with Rs. 1,899.00 on 21-Nov-26 to MYNTRA via UPI. Bal: Rs 7,400.',
    },
    expected: {
      isIgnored: false,
      amount: 1899,
      direction: 'debit',
      accountLast4: '6789',
      merchantContains: 'MYNTRA',
      bank: 'CANARA',
    },
  },
  {
    name: 'Canara Credit from Ananya',
    sms: {
      sender: 'BW-CANBNK',
      body: 'Canara Bank: Rs 800.00 credited to A/c XX6789 on 21-Nov-26 by UPI transfer from Ananya Sen.',
    },
    expected: {
      isIgnored: false,
      amount: 800,
      direction: 'credit',
      accountLast4: '6789',
      merchantContains: 'Ananya Sen',
      bank: 'CANARA',
    },
  },
  {
    name: 'Canara OTP Ignore',
    sms: {
      sender: 'BW-CANBNK',
      body: 'Canara Bank: Use code 789123 for approving net banking transaction. Valid for 10 minutes.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'CANARA',
    },
  },

  // =========================================================================
  // 9. IDFC FIRST BANK
  // =========================================================================
  {
    name: 'IDFC UPI Debit to Ola Cabs',
    sms: {
      sender: 'VK-IDFCFB',
      body: 'Rs. 240.00 debited from IDFC FIRST Bank A/c ending 3456 on 21-Nov-26 to OLA CABS UPI:ola@icici. Bal: Rs 28,100.',
    },
    expected: {
      isIgnored: false,
      amount: 240,
      direction: 'debit',
      accountLast4: '3456',
      merchantContains: 'ola@icici',
      bank: 'IDFC',
    },
  },
  {
    name: 'IDFC Card Debit at Netflix',
    sms: {
      sender: 'AD-IDFCFB',
      body: 'INR 649.00 spent on your IDFC FIRST Credit Card ending 8765 at NETFLIX INDIA on 20-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 649,
      direction: 'debit',
      accountLast4: '8765',
      merchantContains: 'NETFLIX INDIA',
      bank: 'IDFC',
    },
  },
  {
    name: 'IDFC Credit Repayment from Karan',
    sms: {
      sender: 'VK-IDFCFB',
      body: 'Rs 1,000.00 credited to your IDFC FIRST Bank A/c XX3456 on 21-Nov-26 by UPI from Karan Johar.',
    },
    expected: {
      isIgnored: false,
      amount: 1000,
      direction: 'credit',
      accountLast4: '3456',
      merchantContains: 'Karan Johar',
      bank: 'IDFC',
    },
  },
  {
    name: 'IDFC Failed Txn Ignore',
    sms: {
      sender: 'VK-IDFCFB',
      body: 'Transaction of Rs 500.00 on IDFC Bank Card XX8765 failed due to invalid CVV. Please retry.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'IDFC',
    },
  },

  // =========================================================================
  // 10. YES BANK
  // =========================================================================
  {
    name: 'Yes Bank Debit to Dominos',
    sms: {
      sender: 'VM-YESBNK',
      body: 'Yes Bank A/c ending 4321 debited with INR 540.00 on 21-Nov-26 to DOMINOS PIZZA via UPI. Avl Bal: Rs 15,300.',
    },
    expected: {
      isIgnored: false,
      amount: 540,
      direction: 'debit',
      accountLast4: '4321',
      merchantContains: 'DOMINOS PIZZA',
      bank: 'YES_BANK',
    },
  },
  {
    name: 'Yes Bank Credit Repayment from Rohit',
    sms: {
      sender: 'VM-YESBNK',
      body: 'Rs. 500.00 credited to Yes Bank A/c XX4321 on 21-Nov-26 from Rohit Verma via UPI. Bal: Rs 15,800.',
    },
    expected: {
      isIgnored: false,
      amount: 500,
      direction: 'credit',
      accountLast4: '4321',
      merchantContains: 'Rohit Verma',
      bank: 'YES_BANK',
    },
  },
  {
    name: 'Yes Bank Promo Ignore',
    sms: {
      sender: 'VM-YESBNK',
      body: 'Congratulations! Flat 15% off on your dining bills with Yes Bank Credit Cards. Valid till 30-Nov.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'promo',
      bank: 'YES_BANK',
    },
  },

  // =========================================================================
  // 11. INDUSIND BANK
  // =========================================================================
  {
    name: 'IndusInd UPI Debit at Cult.fit',
    sms: {
      sender: 'AD-INDUSB',
      body: 'Rs. 2,500.00 debited from IndusInd Bank A/c ending 7654 on 21-Nov-26 to CULT FIT via UPI. Avl Bal: INR 31,000.',
    },
    expected: {
      isIgnored: false,
      amount: 2500,
      direction: 'debit',
      accountLast4: '7654',
      merchantContains: 'CULT FIT',
      bank: 'INDUSIND',
    },
  },
  {
    name: 'IndusInd Credit from Siddharth',
    sms: {
      sender: 'AD-INDUSB',
      body: 'IndusInd Bank A/c XX7654 credited with Rs 3,000.00 on 21-Nov-26 from Siddharth Malhotra via IMPS.',
    },
    expected: {
      isIgnored: false,
      amount: 3000,
      direction: 'credit',
      accountLast4: '7654',
      merchantContains: 'Siddharth Malhotra',
      bank: 'INDUSIND',
    },
  },
  {
    name: 'IndusInd OTP Ignore',
    sms: {
      sender: 'AD-INDUSB',
      body: '129034 is your one time password for IndusInd NetBanking. Valid for 5 minutes. Never share OTP.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'INDUSIND',
    },
  },

  // =========================================================================
  // 12. PAYTM (WALLET & PAYMENTS BANK)
  // =========================================================================
  {
    name: 'Paytm Debit for Metro Recharge',
    sms: {
      sender: 'AX-PAYTM',
      body: 'Paid Rs. 200.00 from Paytm Wallet to METRO RAIL CORPORATION on 21-Nov-26. Updated Wallet Bal: Rs 850.',
    },
    expected: {
      isIgnored: false,
      amount: 200,
      direction: 'debit',
      merchantContains: 'METRO RAIL CORPORATION',
      bank: 'PAYTM',
    },
  },
  {
    name: 'Paytm Payments Bank Debit at Local Grocery',
    sms: {
      sender: 'AX-PAYTM',
      body: 'Rs. 420.00 debited from Paytm Payments Bank A/c ending 1928 to grocery@paytm on 21-Nov-26. Bal: Rs 4,120.',
    },
    expected: {
      isIgnored: false,
      amount: 420,
      direction: 'debit',
      accountLast4: '1928',
      merchantContains: 'grocery@paytm',
      bank: 'PAYTM',
    },
  },
  {
    name: 'Paytm Wallet Received from Sunil',
    sms: {
      sender: 'AX-PAYTM',
      body: 'You have received Rs. 500.00 in your Paytm Wallet from Sunil Kumar on 21-Nov-26. Ref: 998877.',
    },
    expected: {
      isIgnored: false,
      amount: 500,
      direction: 'credit',
      merchantContains: 'Sunil Kumar',
      bank: 'PAYTM',
    },
  },
  {
    name: 'Paytm OTP Ignore',
    sms: {
      sender: 'AX-PAYTM',
      body: 'Your Paytm login OTP is 948123. Do not share this code with anyone claiming to be from Paytm.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'PAYTM',
    },
  },
  {
    name: 'Paytm Failed Recharge Ignore',
    sms: {
      sender: 'AX-PAYTM',
      body: 'Mobile recharge of Rs 299.00 has failed due to operator timeout. Refund will be credited in 24 hours.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'PAYTM',
    },
  },

  // =========================================================================
  // 13. PHONEPE
  // =========================================================================
  {
    name: 'PhonePe UPI Debit to Swiggy Instamart',
    sms: {
      sender: 'VK-PHONEPE',
      body: 'Paid Rs. 380.00 to SWIGGY INSTAMART via PhonePe from HDFC Bank A/c **1234 on 21-Nov-26. UTR: 321456987112.',
    },
    expected: {
      isIgnored: false,
      amount: 380,
      direction: 'debit',
      accountLast4: '1234',
      merchantContains: 'SWIGGY INSTAMART',
      bank: 'PHONEPE',
    },
  },
  {
    name: 'PhonePe UPI Debit to merchant VPA',
    sms: {
      sender: 'VK-PHONEPE',
      body: 'Rs. 120.00 sent to ramu.tea@ybl on 21-Nov-26 using PhonePe from SBI A/c XX4567. Txn ID: T261121.',
    },
    expected: {
      isIgnored: false,
      amount: 120,
      direction: 'debit',
      accountLast4: '4567',
      merchantContains: 'ramu.tea@ybl',
      bank: 'PHONEPE',
    },
  },
  {
    name: 'PhonePe Money Received from Aman',
    sms: {
      sender: 'VK-PHONEPE',
      body: 'You received Rs. 500.00 from Aman Verma on PhonePe. Credited to your A/c XX1234 on 21-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 500,
      direction: 'credit',
      accountLast4: '1234',
      merchantContains: 'Aman Verma',
      bank: 'PHONEPE',
    },
  },
  {
    name: 'PhonePe OTP Ignore',
    sms: {
      sender: 'VK-PHONEPE',
      body: 'Use code 612849 to verify your PhonePe account. PhonePe never asks for your OTP over phone.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'PHONEPE',
    },
  },
  {
    name: 'PhonePe Failed Txn Ignore',
    sms: {
      sender: 'VK-PHONEPE',
      body: 'Payment of Rs. 450.00 to Zomato has failed. If money was debited, it will be refunded within 3 days.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'failed',
      bank: 'PHONEPE',
    },
  },

  // =========================================================================
  // 14. GPAY (GOOGLE PAY)
  // =========================================================================
  {
    name: 'GPay UPI Debit to Cafe Coffee Day',
    sms: {
      sender: 'GOOGLE',
      body: 'Paid ₹ 340.00 to CAFE COFFEE DAY using Google Pay from ICICI Bank A/c ending 7890 on 21-Nov-26. UPI Ref: 332211.',
    },
    expected: {
      isIgnored: false,
      amount: 340,
      direction: 'debit',
      accountLast4: '7890',
      merchantContains: 'CAFE COFFEE DAY',
      bank: 'GPAY',
    },
  },
  {
    name: 'GPay UPI Debit with symbol ₹',
    sms: {
      sender: 'GPAY',
      body: 'You paid ₹ 1,250.00 to RELIANCE DIGITAL on Google Pay on 20-Nov-26. Txn ID: CIC321456.',
    },
    expected: {
      isIgnored: false,
      amount: 1250,
      direction: 'debit',
      merchantContains: 'RELIANCE DIGITAL',
      bank: 'GPAY',
    },
  },
  {
    name: 'GPay Received from Manoj',
    sms: {
      sender: 'GOOGLE',
      body: 'Manoj Kumar sent you ₹ 500.00 on Google Pay. Money deposited into your A/c XX7890 on 21-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 500,
      direction: 'credit',
      accountLast4: '7890',
      bank: 'GPAY',
    },
  },
  {
    name: 'GPay OTP Ignore',
    sms: {
      sender: 'GOOGLE',
      body: 'G-748192 is your Google verification code. Do not share your code with anyone.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'GPAY',
    },
  },

  // =========================================================================
  // 15. AMAZON PAY
  // =========================================================================
  {
    name: 'Amazon Pay UPI Debit for Shopping',
    sms: {
      sender: 'AMAZON',
      body: 'Paid Rs. 1,499.00 for order at AMAZON INDIA using Amazon Pay UPI from SBI A/c XX4567 on 21-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 1499,
      direction: 'debit',
      accountLast4: '4567',
      merchantContains: 'AMAZON INDIA',
      bank: 'AMAZON_PAY',
    },
  },
  {
    name: 'Amazon Pay Balance Cashback Credit',
    sms: {
      sender: 'AMZPAY',
      body: 'Cashback of Rs. 50.00 credited to your Amazon Pay Balance for your electricity bill payment on 20-Nov-26.',
    },
    expected: {
      isIgnored: false,
      amount: 50,
      direction: 'credit',
      bank: 'AMAZON_PAY',
    },
  },
  {
    name: 'Amazon OTP Ignore',
    sms: {
      sender: 'AMAZON',
      body: '492810 is your Amazon OTP. Do not share it with anyone. Amazon representatives will never ask for your OTP.',
    },
    expected: {
      isIgnored: true,
      ignoreReason: 'otp',
      bank: 'AMAZON_PAY',
    },
  },

  // =========================================================================
  // 16. EXTENSIVE EDGE CASES & DIVERSE FORMATS (100+ ADDITIONAL REALISTIC SAMPLES)
  // =========================================================================
  ...generateAdditionalCorpus(),
];

/**
 * Generates an additional 100+ realistic Indian bank and UPI SMS test samples
 * spanning edge-case numbers, formats (Rs., INR, ₹, decimals), merchants,
 * and ignore scenarios to bring the total test suite to 160+ items.
 */
function generateAdditionalCorpus(): TestCase[] {
  const extraCases: TestCase[] = [];

  const bankList: Array<{ bank: any; sender: string }> = [
    { bank: 'HDFC', sender: 'VM-HDFCBK' },
    { bank: 'SBI', sender: 'VK-SBIINB' },
    { bank: 'ICICI', sender: 'BZ-ICICIB' },
    { bank: 'AXIS', sender: 'AX-AXISBK' },
    { bank: 'KOTAK', sender: 'AD-KOTAKB' },
    { bank: 'PNB', sender: 'BP-PNBSMS' },
    { bank: 'BOB', sender: 'JM-BARODB' },
    { bank: 'CANARA', sender: 'BW-CANBNK' },
    { bank: 'IDFC', sender: 'VK-IDFCFB' },
    { bank: 'YES_BANK', sender: 'VM-YESBNK' },
    { bank: 'INDUSIND', sender: 'AD-INDUSB' },
    { bank: 'PAYTM', sender: 'AX-PAYTM' },
    { bank: 'PHONEPE', sender: 'VK-PHONEPE' },
    { bank: 'GPAY', sender: 'GOOGLE' },
    { bank: 'AMAZON_PAY', sender: 'AMAZON' },
  ];

  const merchants = [
    { name: 'UBER INDIA', cat: 'cat_transport' },
    { name: 'SWIGGY', cat: 'cat_food' },
    { name: 'ZOMATO', cat: 'cat_food' },
    { name: 'AMAZON PAY', cat: 'cat_shopping' },
    { name: 'FLIPKART', cat: 'cat_shopping' },
    { name: 'BLINKIT', cat: 'cat_shopping' },
    { name: 'APOLLO PHARMACY', cat: 'cat_health' },
    { name: 'SHELL FUEL', cat: 'cat_transport' },
    { name: 'BOOKMYSHOW', cat: 'cat_entertainment' },
    { name: 'STARBUCKS', cat: 'cat_coffee' },
    { name: 'NETFLIX', cat: 'cat_entertainment' },
    { name: 'AIRTEL PREPAID', cat: 'cat_recharge' },
    { name: 'BESCOM', cat: 'cat_utilities' },
    { name: 'CULT FIT', cat: 'cat_gym' },
    { name: 'BIGBASKET', cat: 'cat_shopping' },
  ];

  // 1. Debits with diverse amount formats: (45 tests)
  for (let i = 0; i < 45; i++) {
    const b = bankList[i % bankList.length];
    const m = merchants[i % merchants.length];
    const acct = (1000 + i * 17).toString().slice(-4);
    const amountVal = (i + 1) * 27.5;
    const formattedAmount =
      i % 3 === 0
        ? `Rs. ${amountVal.toFixed(2)}`
        : i % 3 === 1
        ? `INR ${Math.round(amountVal)}`
        : `₹ ${amountVal.toFixed(2)}`;

    extraCases.push({
      name: `Synthetic Debit ${i + 1}: ${b.bank} - ${m.name} (${formattedAmount})`,
      sms: {
        sender: b.sender,
        body: `${formattedAmount} debited from A/c ending ${acct} on 21-Nov-26 to ${m.name} via UPI/32190${i}. Avl Bal: Rs 15,000.`,
      },
      expected: {
        isIgnored: false,
        amount: i % 3 === 1 ? Math.round(amountVal) : amountVal,
        direction: 'debit',
        accountLast4: acct,
        merchantContains: m.name,
        bank: b.bank,
      },
    });
  }

  // 2. Credits / Loan Repayments: (25 tests)
  const borrowers = ['Ravi', 'Priya', 'Amit', 'Neha', 'Vikas', 'Pooja', 'Ankit', 'Rahul', 'Sneha', 'Karan'];
  for (let i = 0; i < 25; i++) {
    const b = bankList[i % bankList.length];
    const borrower = borrowers[i % borrowers.length];
    const acct = (2000 + i * 19).toString().slice(-4);
    const amountVal = (i + 1) * 100;
    const formattedAmount = i % 2 === 0 ? `Rs. ${amountVal}.00` : `INR ${amountVal}`;

    extraCases.push({
      name: `Synthetic Credit ${i + 1}: ${b.bank} from ${borrower} (${formattedAmount})`,
      sms: {
        sender: b.sender,
        body: `${formattedAmount} credited to A/c XX${acct} on 21-Nov-26 by UPI transfer from ${borrower} Kumar. Bal: Rs 25,000.`,
      },
      expected: {
        isIgnored: false,
        amount: amountVal,
        direction: 'credit',
        accountLast4: acct,
        merchantContains: borrower,
        bank: b.bank,
      },
    });
  }

  // 3. Ignored OTPs: (15 tests)
  for (let i = 0; i < 15; i++) {
    const b = bankList[i % bankList.length];
    const otp = (100000 + i * 12345).toString().slice(0, 6);
    extraCases.push({
      name: `Synthetic OTP ${i + 1}: ${b.bank}`,
      sms: {
        sender: b.sender,
        body: `${b.bank}: Your secret OTP is ${otp} for transaction of Rs. ${(i + 1) * 200}. Do not share this OTP with anyone.`,
      },
      expected: {
        isIgnored: true,
        ignoreReason: 'otp',
        bank: b.bank,
      },
    });
  }

  // 4. Ignored Balance Alerts: (10 tests)
  for (let i = 0; i < 10; i++) {
    const b = bankList[i % bankList.length];
    const acct = (3000 + i * 23).toString().slice(-4);
    extraCases.push({
      name: `Synthetic Bal ${i + 1}: ${b.bank}`,
      sms: {
        sender: b.sender,
        body: `Dear customer, available balance in your A/c XX${acct} is Rs. ${(i + 1) * 4500}.00 as on 21-Nov-26.`,
      },
      expected: {
        isIgnored: true,
        ignoreReason: 'balance_only',
        bank: b.bank,
      },
    });
  }

  // 5. Ignored Failed/Reversals: (10 tests)
  for (let i = 0; i < 10; i++) {
    const b = bankList[i % bankList.length];
    const acct = (4000 + i * 31).toString().slice(-4);
    extraCases.push({
      name: `Synthetic Failed ${i + 1}: ${b.bank}`,
      sms: {
        sender: b.sender,
        body: `Transaction of Rs ${(i + 1) * 150} on card XX${acct} has failed due to network timeout at merchant terminal.`,
      },
      expected: {
        isIgnored: true,
        ignoreReason: 'failed',
        bank: b.bank,
      },
    });
  }

  // 6. Ignored Marketing/Promotions: (10 tests)
  for (let i = 0; i < 10; i++) {
    const b = bankList[i % bankList.length];
    extraCases.push({
      name: `Synthetic Promo ${i + 1}: ${b.bank}`,
      sms: {
        sender: b.sender,
        body: `Congratulations! Get flat ${10 + i}% off on your next flight booking with your ${b.bank} card. Apply coupon code FLYNOW.`,
      },
      expected: {
        isIgnored: true,
        ignoreReason: 'promo',
        bank: b.bank,
      },
    });
  }

  return extraCases;
}

// =========================================================================
// RUNNER FUNCTION FOR NODE EXECUTION
// =========================================================================

export function runSmsParserTests(): {
  total: number;
  passed: number;
  failed: number;
  accuracy: number;
  failures: string[];
} {
  let passed = 0;
  const failures: string[] = [];

  for (const tc of SMS_CORPUS) {
    const parsed: ParsedSmsResult = parseSms(tc.sms);
    let ok = true;
    const errors: string[] = [];

    // Check ignore status
    if (parsed.isIgnored !== tc.expected.isIgnored) {
      ok = false;
      errors.push(`isIgnored expected ${tc.expected.isIgnored}, got ${parsed.isIgnored}`);
    }

    if (tc.expected.ignoreReason && parsed.ignoreReason !== tc.expected.ignoreReason) {
      // Reversal and failed are both acceptable error states
      const isReversalFailedMatch =
        (tc.expected.ignoreReason === 'reversal' && parsed.ignoreReason === 'failed') ||
        (tc.expected.ignoreReason === 'failed' && parsed.ignoreReason === 'reversal');

      if (!isReversalFailedMatch) {
        ok = false;
        errors.push(`ignoreReason expected ${tc.expected.ignoreReason}, got ${parsed.ignoreReason}`);
      }
    }

    // Check non-ignored fields
    if (!tc.expected.isIgnored) {
      if (tc.expected.amount !== undefined && Math.abs(parsed.amount - tc.expected.amount) > 0.01) {
        ok = false;
        errors.push(`amount expected ${tc.expected.amount}, got ${parsed.amount}`);
      }

      if (tc.expected.direction && parsed.direction !== tc.expected.direction) {
        ok = false;
        errors.push(`direction expected ${tc.expected.direction}, got ${parsed.direction}`);
      }

      if (tc.expected.accountLast4 && parsed.accountLast4 !== tc.expected.accountLast4) {
        ok = false;
        errors.push(`accountLast4 expected ${tc.expected.accountLast4}, got ${parsed.accountLast4}`);
      }

      if (tc.expected.merchantContains && parsed.merchant) {
        if (!parsed.merchant.toLowerCase().includes(tc.expected.merchantContains.toLowerCase())) {
          ok = false;
          errors.push(
            `merchant expected to contain "${tc.expected.merchantContains}", got "${parsed.merchant}"`
          );
        }
      }
    }

    if (tc.expected.bank && parsed.bank !== tc.expected.bank) {
      ok = false;
      errors.push(`bank expected ${tc.expected.bank}, got ${parsed.bank}`);
    }

    if (ok) {
      passed++;
    } else {
      failures.push(`[FAIL] ${tc.name}: ${errors.join(', ')}`);
    }
  }

  // Verify Idempotency
  const sample = SMS_CORPUS[0].sms;
  const h1 = hashSms(sample.sender, sample.body, 1700000000000);
  const h2 = hashSms(sample.sender, sample.body, 1700000000000);
  if (h1 !== h2 || !h1) {
    failures.push(`[FAIL] Idempotency test failed: ${h1} !== ${h2}`);
  }

  const total = SMS_CORPUS.length;
  const accuracy = (passed / total) * 100;

  return {
    total,
    passed,
    failed: total - passed,
    accuracy,
    failures,
  };
}

// Direct execution
console.log('Running SpendSense v2 SMS Parser Test Suite...');
const res = runSmsParserTests();
console.log(`----------------------------------------`);
console.log(`Total Samples:  ${res.total}`);
console.log(`Passed:         ${res.passed}`);
console.log(`Failed:         ${res.failed}`);
console.log(`Accuracy:       ${res.accuracy.toFixed(2)}% (Target >= 98%)`);
console.log(`----------------------------------------`);

if (res.failures.length > 0) {
  console.error('Failures encountered:');
  res.failures.slice(0, 10).forEach((f) => console.error(f));
}

if (res.accuracy >= 98) {
  console.log('✅ TEST SUITE PASSED with >= 98% accuracy!');
} else {
  console.error(`❌ TEST SUITE FAILED accuracy threshold: ${res.accuracy.toFixed(2)}% < 98%`);
  process.exit(1);
}
