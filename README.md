# Legal Auto Balance Calculator

A web application that processes bank statement PDFs to calculate account balances and interest up to a specified date of death.

## Features

- **PDF Upload**: Upload any bank statement PDF
- **Transaction Extraction**: Automatically extracts credits and debits from PDF
- **Balance Calculation**: Calculates total balance up to date of death
- **Interest Calculation**: Applies interest using the formula: `(day of death / total month days) × interest rate × balance`
- **Transaction Display**: Shows all extracted transactions with dates, descriptions, and amounts
- **Professional UI**: Clean, responsive design suitable for legal professionals

## How to Use

1. **Upload PDF**: Select your bank statement PDF file
2. **Enter Date of Death**: Choose the date of death using the date picker
3. **Enter Interest Rate**: Input the applicable interest rate as a percentage
4. **Calculate**: Click the calculate button to process the statement
5. **Review Results**: View the calculated balance, interest, and total amount
6. **Examine Transactions**: Review all extracted transactions in chronological order

## Testing

To test the application:

1. **Start the development server**: `npm start`
2. **Open in browser**: Navigate to `http://localhost:3000`
3. **Upload a PDF**: Use any bank statement PDF or create a simple test PDF
4. **Enter parameters**: Date of death and interest rate
5. **Calculate**: Click the calculate button to process

## Technical Details

### Interest Calculation Formula
```
Interest = (Day of Death / Total Days in Month) × (Interest Rate / 100) × Balance
```

### PDF Processing
- Uses `react-pdf` and `pdfjs-dist` libraries for browser-compatible PDF text extraction
- Regex-based transaction detection for dates and amounts
- Supports multiple date formats (MM/DD/YYYY, YYYY-MM-DD, DD-MM-YYYY)
- Handles various currency formats
- Processes all pages of multi-page PDF documents
- Uses local PDF.js worker file for reliable offline functionality

### Balance Calculation
- Includes all transactions up to and including the date of death
- Credits increase balance, debits decrease balance
- Transactions are sorted chronologically

## Installation & Development

```bash
# Install dependencies
npm install

# Start development server
npm start

# Build for production
npm run build
```

## Dependencies

- React 18+
- TypeScript
- react-pdf
- pdfjs-dist
- date-fns

## Troubleshooting

### PDF Processing Issues
If you encounter PDF processing errors:
1. **Check browser console** for specific error messages
2. **Ensure PDF is not corrupted** - try with a different PDF file
3. **Verify PDF contains text** - scanned PDFs may not work
4. **Check network connectivity** - worker file is served locally

### Common Issues
- **"Failed to fetch PDF worker"**: Restart the development server
- **"No transactions found"**: PDF may not contain readable text data
- **"Invalid date format"**: Ensure date of death is in correct format

## Browser Support

- Chrome 90+
- Firefox 88+
- Safari 14+
- Edge 90+

## File Format Requirements

The application works best with standard bank statement PDFs that contain:
- Transaction dates in recognizable formats
- Transaction amounts with currency symbols or plain numbers
- Transaction descriptions

For optimal results, ensure your PDF contains clearly formatted transaction data.