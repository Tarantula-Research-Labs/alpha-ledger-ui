"use client";

import { CodeSteps, type CodeStep } from "@/features/files/CodeSteps";
import {
  dbConnectImportsSnippet,
  dbConnectSnippet,
  loadMarketDataLocalImportsSnippet,
  loadMarketDataLocalSnippet,
  loadS3MarketDataImportsSnippet,
  loadS3MarketDataSnippet,
  pushFileImportsSnippet,
  pushFileSnippet,
  retrieveFileImportsSnippet,
  retrieveFileSnippet,
} from "@/features/snippets/snippets";

const FOLDER = "01_data_pipeline";

function steps(experiment: string): CodeStep[] {
  return [
    {
      title: "Connect to the database",
      text: "Opens a connection to the market data in Postgres. Keep the database credentials in a .env file next to your notebook.",
      code: dbConnectSnippet(),
      imports: dbConnectImportsSnippet(),
    },
    {
      title: "Load the data",
      text: "Reads daily prices for the tickers you list. The first run saves them next to your notebook; later runs load that file. Uses db from step 1.",
      code: loadMarketDataLocalSnippet(),
      imports: loadMarketDataLocalImportsSnippet(),
    },
    {
      title: "Load from S3",
      text: "Loads 1, 3, 5, 15-minute or daily bars from the S3 market data into s3_df. Each stock is downloaded once into a subfolder next to your notebook. Needs LEDGER_API_KEY in the .env.",
      code: loadS3MarketDataSnippet(),
      imports: loadS3MarketDataImportsSnippet(),
    },
    {
      title: "Push your data to S3",
      text: "Saves a DataFrame into this experiment's Data Pipeline folder under the name you give it. The same name again saves a new numbered copy (_v2, _v3, …). Needs LEDGER_API_KEY in the .env.",
      code: pushFileSnippet(experiment, FOLDER, "Nifty_Midcap150_OHLCV_daily.parquet"),
      imports: pushFileImportsSnippet(),
    },
    {
      title: "Retrieve it",
      text: "Loads a file you pushed back into a DataFrame, in any notebook. Keeps a copy next to the notebook. Loads the newest version unless you name one.",
      code: retrieveFileSnippet(experiment, FOLDER, "Nifty_Midcap150_PointInTime.parquet"),
      imports: retrieveFileImportsSnippet(),
    },
  ];
}

export function NotebookSteps({ experiment }: { experiment: string }) {
  return <CodeSteps steps={steps(experiment)} />;
}
