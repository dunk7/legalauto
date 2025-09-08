const fs = require('fs');
const pdfParse = require('pdf-parse');

// Read the PDF file
fs.readFile('./Statements_2025-08-11.pdf', async (err, data) => {
  if (err) {
    console.error('Error reading PDF:', err);
    return;
  }

  try {
    const result = await pdfParse(data);
    const text = result.text || '';

    const normalize = (s) => s.replace(/\s+/g, ' ').trim();
    const normalizedText = normalize(text);

    console.log('=== FULL PDF TEXT (first 1200 chars) ===');
    console.log(text.slice(0, 1200));

    console.log('\n=== SEARCH: Int Fee transaction ===');

    // Exact (normalized) phrase match allowing flexible whitespace
    const targetString = 'Int Fee 0509 08/01/25 53 MY MINI FACTORY 2 Berners Road Isli LONDON C# *0861';
    const escapeRegex = (s) => s.replace(/[-/\\^$*+?.()|[\]{}]/g, (m) => `\\${m}`);
    const exactPattern = escapeRegex(targetString).replace(/\s+/g, '\\s+');
    const exactRegex = new RegExp(exactPattern, 'i');
    const exactFound = exactRegex.test(normalizedText);

    // In-order token match (robust to line breaks and extra spacing)
    const tokens = [
      'Int',
      'Fee',
      '0509',
      '08/01/25',
      '53',
      'MY MINI FACTORY',
      '2',
      'Berners',
      'Road',
      'Isli',
      'LONDON',
      'C#',
      '*0861',
    ];
    const tokenPattern = tokens.map(escapeRegex).join('[\\/\s\S]*?');
    const tokenRegex = new RegExp(tokenPattern, 'i');
    const tokenFound = tokenRegex.test(text);

    console.log('Exact normalized phrase found:', exactFound);
    console.log('Token-ordered fuzzy match found:', tokenFound);

    // Show nearby context around the first appearance of key anchors
    const anchors = ['MY MINI FACTORY', 'Int Fee', '*0861', '08/01/25', '8/01', 'LONDON', 'Berners', '0509', '0549'];
    const lines = text.split(/\r?\n/);
    anchors.forEach((anchor) => {
      const idx = lines.findIndex((l) => l.includes(anchor));
      if (idx !== -1) {
        const start = Math.max(0, idx - 2);
        const end = Math.min(lines.length, idx + 3);
        console.log(`\n--- Context around "${anchor}" (lines ${start}-${end - 1}) ---`);
        for (let i = start; i < end; i++) {
          console.log(`Line ${i}: ${lines[i]}`);
        }
      }
    });

    if (exactFound || tokenFound) {
      console.log('\nRESULT: The specified Int Fee transaction EXISTS in the PDF.');
      process.exitCode = 0;
    } else {
      console.log('\nRESULT: The specified Int Fee transaction was NOT found.');
      process.exitCode = 2;
    }

    // Now replicate app parsing for Withdrawals and attempt to capture transactions
    console.log('\n=== APP-LIKE WITHDRAWAL PARSING ===');
    const withdrawalsSectionPattern = /Withdrawals\s*and\s*Deductions[\s\S]*?$/i;
    const withdrawalsMatch = normalizedText.match(withdrawalsSectionPattern) || text.match(withdrawalsSectionPattern);
    if (withdrawalsMatch) {
      let section = withdrawalsMatch[0];
      console.log('Found Withdrawals section (first 300 chars):');
      console.log(section.slice(0, 300));

      // Normalize as in app
      section = section
        .replace(/[\u2212\u2013\u2014]/g, '-')
        .replace(/IntFee/gi, 'Int Fee');

      const txRegex = /(\d{1,2}\/\d{1,2})\s*(-\s*[\d,]*\.?\d{2})\s*(.+?)(?=\d{1,2}\/\d{1,2}\s*-|$)/g;
      const matches = Array.from(section.matchAll(txRegex));
      console.log(`Parsed withdrawals: ${matches.length} matches`);
      matches.forEach((m, i) => {
        const date = m[1];
        const amountStr = m[2].replace(/\s+/g, '').replace(/,/g, '');
        const amount = Math.abs(parseFloat(amountStr));
        const desc = m[3].slice(0, 140);
        console.log(`${i + 1}) ${date}  -$${amount.toFixed(2)}  ${desc}`);
      });

      // Specifically check for our target date and amount
      const hasTarget = matches.some(m => m[1].startsWith('8/01') && /-\s*\.09|-\s*0\.09/.test(m[2]));
      console.log('Contains 8/01 debit of $0.09:', hasTarget);
    } else {
      console.log('No Withdrawals section found with app-like pattern.');
    }
  } catch (error) {
    console.error('Error parsing PDF:', error);
    process.exitCode = 1;
  }
});