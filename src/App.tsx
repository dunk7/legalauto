import React, { useState, useCallback } from 'react';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import './App.css';

// Configure PDF.js worker
GlobalWorkerOptions.workerSrc = `${process.env.PUBLIC_URL}/pdf.worker.min.js`;

interface Transaction {
  date: Date;
  description: string;
  amount: number;
  type: 'credit' | 'debit';
  balance?: number; // Running balance after this transaction
}

interface CalculationResult {
  balance: number;
  interest: number;
  total: number;
}

interface AccountInfo {
  accountNumber?: string;
  previousBalance?: number;
  statementDates?: string;
}

function App() {
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [dateOfDeath, setDateOfDeath] = useState<string>('');
  const [interestRate, setInterestRate] = useState<string>('');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [result, setResult] = useState<CalculationResult | null>(null);
  const [accountInfo, setAccountInfo] = useState<AccountInfo | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string>('');

  const handleFileUpload = useCallback((event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file && file.type === 'application/pdf') {
      setPdfFile(file);
      setError('');
    } else {
      setError('Please select a valid PDF file');
    }
  }, []);

  const parsePDF = async (file: File): Promise<string> => {
    const arrayBuffer = await file.arrayBuffer();
    const pdf = await getDocument({ data: arrayBuffer }).promise;

    let fullText = '';
    console.log(`📄 PDF loaded: ${pdf.numPages} pages`);

    // Extract text from all pages
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const textContent = await page.getTextContent();
      const pageText = textContent.items
        .map((item: any) => item.str)
        .join(' ');
      fullText += pageText + '\n';

      console.log(`📖 Page ${pageNum} extracted text:`, pageText.substring(0, 200));
    }

    console.log('📝 Full extracted text:', fullText.substring(0, 500));
    return fullText;
  };

  const extractAccountInfo = (text: string): AccountInfo => {
    const accountInfo: AccountInfo = {};

    // Extract account number
    const accountNumberMatch = text.match(/Account Number\s*[X]*(\d{4})/i);
    if (accountNumberMatch) {
      accountInfo.accountNumber = `****${accountNumberMatch[1]}`;
    }

    // Extract previous balance
    const previousBalanceMatch = text.match(/Previous Balance\s*\$?([\d,]+\.\d{2})/i);
    if (previousBalanceMatch) {
      accountInfo.previousBalance = parseFloat(previousBalanceMatch[1].replace(',', ''));
    }

    // Extract statement period (capture only date range like MM/DD/YY thru MM/DD/YY)
    const periodRegex = /Statement\s*(?:Period|Dates?)\s*[:\-]?\s*(?:From\s*)?(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s*(?:to|thru|through|–|-|—)\s*(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/i;
    const periodMatch = text.match(periodRegex);
    if (periodMatch) {
      accountInfo.statementDates = `${periodMatch[1]} thru ${periodMatch[2]}`;
    } else {
      // Fallback: look near the label and extract the first two dates
      const labelIndex = text.search(/Statement\s*(?:Period|Dates?)/i);
      if (labelIndex !== -1) {
        const windowText = text.slice(labelIndex, labelIndex + 160);
        const dates = Array.from(windowText.matchAll(/(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)/g)).map(m => m[1]);
        if (dates.length >= 2) {
          accountInfo.statementDates = `${dates[0]} thru ${dates[1]}`;
        }
      }
    }

    console.log('📊 Extracted Account Info:', accountInfo);
    return accountInfo;
  };

  const extractTransactions = (text: string, deathDate: Date): Transaction[] => {
    console.log('🔍 Starting transaction extraction...');
    console.log(`📅 Filtering for month of death: ${deathDate.getMonth() + 1}/${deathDate.getFullYear()}`);

    const transactions: Transaction[] = [];

    // Process Deposits section
    const depositsSectionPattern = /Deposits\s*and\s*Additions[\s\S]*?(?=Withdrawals|$)/i;
    const depositsMatch = text.match(depositsSectionPattern);

    if (depositsMatch) {
      console.log('📥 Found Deposits and Additions section');
      processTransactionSection(depositsMatch[0], 'credit', deathDate, transactions);
    } else {
      console.log('❌ Deposits and Additions section not found');
    }

    // Process Withdrawals section
    const withdrawalsSectionPattern = /Withdrawals\s*and\s*Deductions[\s\S]*?(?=$)/i;
    const withdrawalsMatch = text.match(withdrawalsSectionPattern);

    if (withdrawalsMatch) {
      console.log('📤 Found Withdrawals and Deductions section');
      processTransactionSection(withdrawalsMatch[0], 'debit', deathDate, transactions);
    } else {
      console.log('❌ Withdrawals and Deductions section not found');
    }

    console.log(`\n📊 Extraction Summary:`);
    console.log(`- Total transactions found: ${transactions.length}`);
    console.log(`- Filtered to month of death: ${deathDate.getMonth() + 1}/${deathDate.getFullYear()}`);
    console.log(`- Death date: ${deathDate.toLocaleDateString()}`);

    // Log all found transactions for debugging
    if (transactions.length > 0) {
      console.log('\n📋 All found transactions:');
      transactions.forEach((t, i) => {
        console.log(`${i+1}. ${t.date.toLocaleDateString()} - $${t.amount.toFixed(2)} - ${t.description}`);
      });
    }

    // Whole-text debit scan: capture any MM/DD -amount description sequences, regardless of section
    try {
      const normalizedAllText = text.replace(/[\u2212\u2013\u2014]/g, '-');

      const debitRegex = /(\d{1,2}\/\d{1,2})\s*-\s*([\d,]*\.?\d{2}|\.\d{2})\s*([\s\S]*?)(?=(\d{1,2}\/\d{1,2})\s*-|\bDaily\s*Balance\s*Summary\b|\bStatement\s*of\s*Account\b|$)/gi;
      const genericMatches = Array.from(normalizedAllText.matchAll(debitRegex));
      console.log(`\n🧭 Whole-text debit scan matches: ${genericMatches.length}`);

      const makeKey = (d: Date, amt: number, desc: string) => {
        const dateKey = `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
        const amtKey = amt.toFixed(2);
        const descKey = desc.replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 48);
        return `${dateKey}|${amtKey}|${descKey}`;
      };

      const existingKeys = new Set(
        transactions
          .filter(t => t.type === 'debit')
          .map(t => makeKey(t.date, t.amount, t.description))
      );

      for (const m of genericMatches) {
        const dateStr = m[1];
        const amountStrRaw = m[2];
        const descRaw = (m[3] || '').replace(/\s+/g, ' ').trim();

        const cleanedAmt = amountStrRaw.replace(/\s+/g, '').replace(/,/g, '');
        const parsedAmt = parseFloat(cleanedAmt.startsWith('.') ? `0${cleanedAmt}` : cleanedAmt);
        const amount = Math.abs(parsedAmt);

        const [mm, dd] = dateStr.split('/').map(s => parseInt(s, 10));
        const date = new Date(deathDate.getFullYear(), mm - 1, dd);

        if (!isFinite(amount) || !(mm >= 1 && mm <= 12) || !(dd >= 1 && dd <= 31)) continue;
        if (date > deathDate) {
          console.log(`⏭️ Whole-text skip (after DoD): ${date.toLocaleDateString()} - ${descRaw.slice(0, 60)}`);
          continue;
        }

        const key = makeKey(date, amount, descRaw);
        if (existingKeys.has(key)) continue;

        transactions.push({ date, description: descRaw.slice(0, 200), amount, type: 'debit' });
        existingKeys.add(key);
        console.log(`➕ Whole-text add: ${date.toLocaleDateString()} - DEBIT $${amount.toFixed(2)} - ${descRaw.slice(0, 80)}`);
      }
    } catch (e) {
      console.log('⚠️ Whole-text debit scan error:', e instanceof Error ? e.message : String(e));
    }

    // Whole-text credit scan: capture any MM/DD amount description sequences, regardless of section
    try {
      const normalizedAllText = text;
      const dailyStartIdx = normalizedAllText.search(/Daily\s*Balance\s*Summary/i);

      const creditRegex = /(\d{1,2}\/\d{1,2})\s*([\d,]*\.\d{2}|\.\d{2})\s*([\s\S]*?)(?=(\d{1,2}\/\d{1,2})\s*[\d]|\bWithdrawals\s*and\s*Deductions\b|\bDaily\s*Balance\s*Summary\b|\bStatement\s*of\s*Account\b|$)/gi;
      const genericCreditMatches = Array.from(normalizedAllText.matchAll(creditRegex));
      console.log(`\n🧭 Whole-text credit scan matches: ${genericCreditMatches.length}`);

      const makeKey = (d: Date, amt: number, desc: string) => {
        const dateKey = `${d.getFullYear()}-${d.getMonth()+1}-${d.getDate()}`;
        const amtKey = `C${amt.toFixed(2)}`;
        const descKey = desc.replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 48);
        return `${dateKey}|${amtKey}|${descKey}`;
      };

      const existingCreditKeys = new Set(
        transactions
          .filter(t => t.type === 'credit')
          .map(t => makeKey(t.date, t.amount, t.description))
      );

      for (const m of genericCreditMatches) {
        const matchStart = typeof m.index === 'number' ? m.index : -1;
        const dateStr = m[1];
        const amountStrRaw = m[2];
        const descRaw = (m[3] || '').replace(/\s+/g, ' ').trim();

        // Skip matches inside Daily Balance Summary or with no alphabetic description (likely balance table)
        if (dailyStartIdx !== -1 && matchStart >= dailyStartIdx) {
          console.log(`⏭️ Whole-text credit skip (Daily Balance Summary): ${dateStr} $${amountStrRaw}`);
          continue;
        }
        if (!/[A-Za-z]/.test(descRaw)) {
          console.log(`⏭️ Whole-text credit skip (no alpha desc): ${dateStr} $${amountStrRaw}`);
          continue;
        }

        let cleanedAmt = amountStrRaw.replace(/\s+/g, '').replace(/,/g, '');
        if (cleanedAmt.startsWith('.')) cleanedAmt = `0${cleanedAmt}`;
        const amount = parseFloat(cleanedAmt);

        const [mm, dd] = dateStr.split('/').map(s => parseInt(s, 10));
        const date = new Date(deathDate.getFullYear(), mm - 1, dd);

        if (!isFinite(amount) || !(mm >= 1 && mm <= 12) || !(dd >= 1 && dd <= 31)) continue;
        if (date > deathDate) {
          console.log(`⏭️ Whole-text credit skip (after DoD): ${date.toLocaleDateString()} - ${descRaw.slice(0, 60)}`);
          continue;
        }

        const key = makeKey(date, amount, descRaw);
        if (existingCreditKeys.has(key)) continue;

        transactions.push({ date, description: descRaw.slice(0, 200), amount, type: 'credit' });
        existingCreditKeys.add(key);
        console.log(`➕ Whole-text credit add: ${date.toLocaleDateString()} - CREDIT $${amount.toFixed(2)} - ${descRaw.slice(0, 80)}`);
      }
    } catch (e) {
      console.log('⚠️ Whole-text credit scan error:', e instanceof Error ? e.message : String(e));
    }

    return transactions.sort((a, b) => a.date.getTime() - b.date.getTime());
  };

  const processTransactionSection = (sectionText: string, transactionType: 'credit' | 'debit', deathDate: Date, transactions: Transaction[]) => {
    // For withdrawals, the format is different - multiple transactions per line
    if (transactionType === 'debit') {
      console.log('🔄 Processing withdrawals with specialized parser...');
      console.log('🔍 Withdrawal section text:', sectionText.substring(0, 500));

      // Normalize text quirks observed in PDF extraction
      const normalizedSectionText = sectionText
        // Normalize different minus characters to '-'
        .replace(/[\u2212\u2013\u2014]/g, '-')
        // Sometimes 'IntFee' appears without a space
        .replace(/IntFee/gi, 'Int Fee');

      // Check specifically for Int Fee
      const intFeeMatches = normalizedSectionText.match(/Int Fee/gi);
      console.log('🔍 Int Fee matches in withdrawal section:', intFeeMatches);

      // Check for small amounts like 0.09 or .09
      const smallAmountMatches = normalizedSectionText.match(/0\.09|\.09|-0\.09|-\.09/g);
      console.log('🔍 Small amount matches in withdrawal section:', smallAmountMatches);

      // Split the withdrawal section by individual transactions
      // Each transaction starts with MM/DD followed by negative amount
      // Allow missing spaces between date, amount, and description (e.g., "8/01-.09IntFee...")
      const transactionMatches = Array.from(
        normalizedSectionText.matchAll(/(\d{1,2}\/\d{1,2})\s*(-\s*[\d,]*\.?\d{2})\s*(.+?)(?=\d{1,2}\/\d{1,2}\s*-|$)/g)
      );

      console.log(`📊 Found ${transactionMatches.length} withdrawal matches`);

      // Debug: show all matches found
      transactionMatches.forEach((match, index) => {
        console.log(`Match ${index}: "${match[0]}"`);
      });

      let transactionCount = 0;

      for (const match of transactionMatches) {
        const dateStr = match[1];
        const amountStr = match[2];
        const description = match[3];

        console.log(`🎯 Found withdrawal: ${dateStr} | ${amountStr} | "${description}"`);

        // Convert negative to positive; allow optional whitespace after '-'
        const amount = Math.abs(parseFloat(amountStr.replace(/\s+/g, '').replace(/,/g, '')));

        try {
          // Parse date
          const parts = dateStr.split('/');
          const month = parseInt(parts[0]) - 1;
          const day = parseInt(parts[1]);
          const year = deathDate.getFullYear();
          const date = new Date(year, month, day);

          // Include ALL transactions up to and including the date of death
          if (date <= deathDate) {
            console.log(`✅ Including withdrawal: ${date.toLocaleDateString()} - DEBIT $${amount.toFixed(2)} - ${description.trim()}`);

            transactions.push({
              date,
              description: description.trim(),
              amount,
              type: 'debit'
            });

            transactionCount++;
          } else {
            console.log(`⏭️ Skipping withdrawal (after date of death): ${date.toLocaleDateString()}`);
          }

        } catch (e) {
          console.log(`❌ Error parsing withdrawal: ${e instanceof Error ? e.message : String(e)}`);
          continue;
        }
      }

      console.log(`📋 Found ${transactionCount} withdrawal transactions`);
      return;
    }

    // For credits (deposits), handle columnar format like withdrawals
    if (transactionType === 'credit') {
      console.log('🔄 Processing credits with specialized columnar parser...');

      // Extract dates, descriptions, and amounts from the columnar format
      // Split by section headers
      console.log('🔍 Credit section text:', sectionText.substring(0, 200));

      const dateStart = sectionText.indexOf('Date');
      const descStart = sectionText.indexOf('Description');
      const amountStart = sectionText.indexOf('Amount');

      console.log('🔍 Header positions:', { dateStart, descStart, amountStart });

      // The credit section is in a mixed format, not clean columns
      // Extract data using regex patterns that look for the mixed format
      console.log('🔄 Using mixed format parser for credits...');

      // Pattern to match: date amount description (tolerate collapsed spacing and amounts like .65)
      const creditMatches = Array.from(
        sectionText.matchAll(/(\d{1,2}\/\d{1,2})\s*([\d,]*\.\d{2}|\.\d{2})\s*([^0-9][\s\S]+?)(?=\d{1,2}\/\d{1,2}\s*[\d]|$)/g)
      );

      console.log(`📊 Found ${creditMatches.length} credit matches`);

      let transactionCount = 0;
      for (const match of creditMatches) {
        const dateStr = match[1];
        const amountStr = match[2];
        const description = match[3]?.trim();

        if (!dateStr || !amountStr || !description) {
          console.log(`❌ Missing data for credit transaction: date=${dateStr}, amount=${amountStr}, desc=${description}`);
          continue;
        }

        console.log(`🎯 Found credit: ${dateStr} | $${amountStr} | "${description}"`);

        let normalizedAmountStr = amountStr.replace(/\s+/g, '').replace(/,/g, '');
        if (normalizedAmountStr.startsWith('.')) normalizedAmountStr = `0${normalizedAmountStr}`;
        const amount = parseFloat(normalizedAmountStr);

        try {
          // Parse date
          const parts = dateStr.split('/');
          const month = parseInt(parts[0]) - 1;
          const day = parseInt(parts[1]);
          const year = deathDate.getFullYear();
          const date = new Date(year, month, day);

          // Include ALL transactions up to and including the date of death
          if (date <= deathDate) {
            console.log(`✅ Including credit: ${date.toLocaleDateString()} - CREDIT $${amount.toFixed(2)} - ${description}`);

            transactions.push({
              date,
              description: description,
              amount,
              type: 'credit'
            });

            transactionCount++;
          } else {
            console.log(`⏭️ Skipping credit (after date of death): ${date.toLocaleDateString()}`);
          }

        } catch (e) {
          console.log(`❌ Error parsing credit: ${e instanceof Error ? e.message : String(e)}`);
          continue;
        }
      }

      console.log(`📋 Found ${transactionCount} credit transactions`);
      return;
    }
  };

  const calculateBalance = (transactions: Transaction[], cutoffDate: Date, previousBalance: number): number => {
    let balance = previousBalance;
    for (const transaction of transactions) {
      if (transaction.date <= cutoffDate) {
        if (transaction.type === 'credit') {
          balance += transaction.amount;
        } else {
          balance -= transaction.amount;
        }
        // Update running balance for this transaction
        transaction.balance = balance;
      }
    }
    return balance;
  };

  const calculateInterest = (balance: number, dateOfDeath: Date, interestRate: number): number => {
    const dayOfDeath = dateOfDeath.getDate();
    const totalDaysInMonth = new Date(dateOfDeath.getFullYear(), dateOfDeath.getMonth() + 1, 0).getDate();

    return (dayOfDeath / totalDaysInMonth) * (interestRate / 100) * balance;
  };

  const handleCalculate = async () => {
    if (!pdfFile || !dateOfDeath || !interestRate) {
      setError('Please fill in all fields');
      return;
    }

    setIsProcessing(true);
    setError('');

    try {
      const pdfText = await parsePDF(pdfFile);
      const extractedAccountInfo = extractAccountInfo(pdfText);

      const deathDate = new Date(dateOfDeath);
      const extractedTransactions = extractTransactions(pdfText, deathDate);

      setAccountInfo(extractedAccountInfo);

      if (extractedTransactions.length === 0) {
        // Still show account info even if no transactions found
        if (extractedAccountInfo.previousBalance !== undefined) {
          setError(`No transactions found, but extracted account information. Previous Balance: $${extractedAccountInfo.previousBalance.toFixed(2)}`);
        } else {
          setError('No transactions found in the PDF. Please check the file format.');
        }
        return;
      }
      // Calculate balance starting from previous balance
      const previousBalance = extractedAccountInfo.previousBalance || 0;
      const finalBalance = calculateBalance(extractedTransactions, deathDate, previousBalance);

      const interest = calculateInterest(finalBalance, deathDate, parseFloat(interestRate));

      setTransactions(extractedTransactions);
      setResult({
        balance: finalBalance,
        interest,
        total: finalBalance + interest
      });
    } catch (err) {
      setError('Error processing PDF: ' + (err as Error).message);
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="App">
      <header className="App-header">
        <h1>Legal Auto Balance Calculator</h1>
        <p>Calculate balance and interest from bank statements up to date of death</p>
      </header>

      <main className="calculator-container">
        {isProcessing && (
          <div className="loading-overlay" role="status" aria-live="polite" aria-busy="true">
            <div className="spinner" aria-hidden="true"></div>
            <div className="loading-text">Processing PDF…</div>
          </div>
        )}
        <div className="input-section">
          <div className="form-group">
            <label htmlFor="pdf-upload">Bank Statement PDF:</label>
            <input
              type="file"
              id="pdf-upload"
              accept=".pdf"
              onChange={handleFileUpload}
            />
          </div>

          <div className="form-group">
            <label htmlFor="date-of-death">Date of Death:</label>
            <input
              type="date"
              id="date-of-death"
              value={dateOfDeath}
              onChange={(e) => setDateOfDeath(e.target.value)}
            />
          </div>

          <div className="form-group">
            <label htmlFor="interest-rate">Interest Rate (%):</label>
            <input
              type="number"
              id="interest-rate"
              step="0.01"
              value={interestRate}
              onChange={(e) => setInterestRate(e.target.value)}
              placeholder="e.g. 5.25"
            />
          </div>

          <button
            onClick={handleCalculate}
            disabled={isProcessing || !pdfFile || !dateOfDeath || !interestRate}
            className="calculate-btn"
          >
            {isProcessing ? 'Processing...' : 'Calculate'}
          </button>
        </div>

        {error && <div className="error-message">{error}</div>}

        {accountInfo && (
          <div className="account-info-section">
            <h2>Account Information</h2>
            <div className="account-details">
              {accountInfo.accountNumber && (
                <div className="account-item">
                  <span className="account-label">Account Number:</span>
                  <span className="account-value mono">{accountInfo.accountNumber}</span>
                </div>
              )}
              {accountInfo.previousBalance !== undefined && (
                <div className="account-item">
                  <span className="account-label">Previous Balance:</span>
                  <span className="account-value">${accountInfo.previousBalance.toFixed(2)}</span>
                </div>
              )}
              {accountInfo.statementDates && (
                <div className="account-item">
                  <span className="account-label">Statement Period:</span>
                  <span className="account-value">{accountInfo.statementDates}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {result && (
          <div className="results-section">
            <h2>Calculation Results</h2>
            <div className="result-item">
              <span className="result-label">Balance up to date of death:</span>
              <span className="result-value">${result.balance.toFixed(2)}</span>
            </div>
            <div className="result-item">
              <span className="result-label">Calculated Interest:</span>
              <span className="result-value">${result.interest.toFixed(2)}</span>
            </div>
            <div className="result-item total">
              <span className="result-label">Total Amount:</span>
              <span className="result-value">${result.total.toFixed(2)}</span>
            </div>
          </div>
        )}

        {transactions.length > 0 && (
          <div className="transactions-section">
            <h2>Transactions Found ({transactions.length})</h2>
            <div className="transactions-summary">
              <div className="summary-item">
                <span className="summary-label">Total Credits:</span>
                <span className="summary-value credit">
                  +${transactions.reduce((sum, t) => sum + (t.type === 'credit' ? t.amount : 0), 0).toFixed(2)}
                </span>
              </div>
              <div className="summary-item">
                <span className="summary-label">Total Debits:</span>
                <span className="summary-value debit">
                  -${transactions.reduce((sum, t) => sum + (t.type === 'debit' ? t.amount : 0), 0).toFixed(2)}
                </span>
              </div>
            </div>
            <div className="transactions-list">
              {/* Column Headers */}
              <div className="transaction-header">
                <span className="transaction-date">Date</span>
                <span className="transaction-description">Description</span>
                <span className="transaction-amount">Amount</span>
                <span className="transaction-balance">Balance</span>
              </div>
              {transactions.map((transaction, index) => (
                <div key={index} className={`transaction-item ${transaction.type}`}>
                  <span className="transaction-date">
                    {transaction.date.toLocaleDateString()}
                  </span>
                  <span className="transaction-description">
                    {transaction.description}
                  </span>
                  <span className="transaction-amount">
                    {transaction.type === 'credit' ? '+' : '-'}${transaction.amount.toFixed(2)}
                  </span>
                  <span className="transaction-balance">
                    ${transaction.balance?.toFixed(2) || 'N/A'}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
      <footer className="app-footer">
        <span>Legal Auto</span>
        <span className="dot">•</span>
        <span>Balance & Interest Calculator</span>
      </footer>
    </div>
  );
}

export default App;
