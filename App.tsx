import React, { useState, useCallback } from 'react';
import { FileUpload } from './components/FileUpload';
import { ResultsDisplay } from './components/ResultsDisplay';
import { Spinner } from './components/Spinner';
import { DocumentIcon, SparklesIcon } from './components/icons';
import { convertPdfToImages, fileToGenerativePart } from './utils/fileUtils';
import { extractTransactionsFromStatement } from './services/geminiService';
import type { Part } from '@google/genai';

export interface TableData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface SummaryData {
  transactionCount: number;
  totalIncome: number;
  totalSpending: number; // Should be a negative number
}

const parseCsv = (csvText: string): { headers: string[], rows: Record<string, string>[] } | null => {
    if (!csvText) return null;

    const lines = csvText.trim().split('\n');
    if (lines.length < 1) return null;

    const parseLine = (line: string): string[] => {
        const values = [];
        let currentVal = '';
        let inQuotes = false;
        for (let i = 0; i < line.length; i++) {
            const char = line[i];

            if (char === '"') {
                if (inQuotes && i + 1 < line.length && line[i + 1] === '"') {
                    // This is an escaped quote
                    currentVal += '"';
                    i++; // Skip the second quote
                } else {
                    // This is a start or end quote
                    inQuotes = !inQuotes;
                }
            } else if (char === ',' && !inQuotes) {
                values.push(currentVal);
                currentVal = '';
            } else {
                currentVal += char;
            }
        }
        values.push(currentVal); // Add the last value
        return values;
    };

    const headers = parseLine(lines[0]);
    // A valid header should have at least one column.
    if (headers.length === 0 || (headers.length === 1 && headers[0].trim() === '')) {
        return null;
    }

    const rows = lines.slice(1).filter(line => line.trim() !== '').map(line => {
        const values = parseLine(line);
        const rowData: Record<string, string> = {};
        headers.forEach((header, index) => {
            rowData[header] = values[index] !== undefined ? values[index].trim() : '';
        });
        return rowData;
    });

    return { headers, rows };
};


const App: React.FC = () => {
  const [files, setFiles] = useState<File[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [csvData, setCsvData] = useState<string>('');
  const [tableData, setTableData] = useState<TableData | null>(null);
  const [summaryData, setSummaryData] = useState<SummaryData | null>(null);
  const [error, setError] = useState<string>('');

  const handleFileChange = (selectedFiles: File[]) => {
    setFiles(selectedFiles);
    setCsvData('');
    setTableData(null);
    setSummaryData(null);
    setError('');
  };

  const handleProcessStatement = useCallback(async () => {
    if (files.length === 0) {
      setError('Please select one or more files first.');
      return;
    }

    setIsProcessing(true);
    setCsvData('');
    setTableData(null);
    setSummaryData(null);
    setError('');

    try {
      const imageParts: Part[] = [];

      for (const file of files) {
        if (file.type === 'application/pdf') {
          const images = await convertPdfToImages(file);
          const pdfImageParts = images.map((base64Data) => ({
            inlineData: {
              mimeType: 'image/jpeg',
              data: base64Data.split(',')[1],
            },
          }));
          imageParts.push(...pdfImageParts);
        } else if (file.type.startsWith('image/')) {
          imageParts.push(await fileToGenerativePart(file));
        }
      }
      
      if (imageParts.length === 0) {
        throw new Error('No processable content found in the selected files.');
      }
      
      const result = await extractTransactionsFromStatement(imageParts);
      setCsvData(result);

      const parsedData = parseCsv(result);

      if (parsedData && parsedData.rows.length > 0) {
        setTableData({ headers: parsedData.headers, rows: parsedData.rows });

        // Calculate summary
        let totalIncome = 0;
        let totalSpending = 0;
        parsedData.rows.forEach(row => {
          const amountStr = row['Amount'];
          if (amountStr) {
            const amount = parseFloat(amountStr);
            if (!isNaN(amount)) {
              if (amount > 0) {
                totalIncome += amount;
              } else {
                totalSpending += amount;
              }
            }
          }
        });
        setSummaryData({
          transactionCount: parsedData.rows.length,
          totalIncome,
          totalSpending,
        });
      } else {
        setTableData(null);
        setSummaryData(null);
        if (result.trim()) {
            setError("Failed to parse the extracted data. Displaying raw output in CSV view.");
        }
      }

    } catch (err) {
      console.error(err);
      if (err instanceof Error) {
          setError(`An error occurred: ${err.message}`);
      } else {
          setError('An unknown error occurred during processing.');
      }
    } finally {
      setIsProcessing(false);
    }
  }, [files]);

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 flex flex-col items-center p-4 sm:p-6 lg:p-8">
      <div className="w-full max-w-4xl mx-auto">
        <header className="text-center mb-8">
          <h1 className="text-4xl sm:text-5xl font-extrabold text-primary-600 dark:text-primary-400 flex items-center justify-center gap-3">
            <DocumentIcon className="w-10 h-10" />
            Financial Statement Review
          </h1>
          <p className="mt-4 text-lg text-gray-600 dark:text-gray-300">
            Upload Financial statements (PDFs or images) to automatically extract transactions into a clean CSV format.
          </p>
        </header>

        <main className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 sm:p-8">
          <div className="space-y-6">
            <FileUpload onFileChange={handleFileChange} isProcessing={isProcessing} />
            
            <button
              onClick={handleProcessStatement}
              disabled={files.length === 0 || isProcessing}
              className="w-full flex items-center justify-center gap-2 px-6 py-3 text-lg font-semibold text-white bg-primary-600 rounded-lg shadow-md hover:bg-primary-700 disabled:bg-primary-300 dark:disabled:bg-gray-600 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-primary-500 transition-all duration-300 ease-in-out transform hover:scale-105"
            >
              {isProcessing ? (
                <>
                  <Spinner />
                  Processing...
                </>
              ) : (
                <>
                  <SparklesIcon className="w-6 h-6" />
                  Extract Transactions
                </>
              )}
            </button>

            {error && (
              <div className="mt-4 p-4 text-center text-red-800 bg-red-100 dark:bg-red-900/50 dark:text-red-300 rounded-lg">
                <p>{error}</p>
              </div>
            )}
            
            {csvData && !isProcessing && <ResultsDisplay csvData={csvData} tableData={tableData} summaryData={summaryData} />}
          </div>
        </main>
        
        <footer className="text-center mt-8 text-sm text-gray-500 dark:text-gray-400">
            <p>Powered by Gemini API. For demonstration purposes only.</p>
        </footer>
      </div>
    </div>
  );
};

export default App;