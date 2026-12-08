import mongoose, { type ClientSession } from "mongoose";

function isStandaloneTransactionError(error: unknown): boolean {
  const err = error as { code?: number; codeName?: string; message?: string } | null;
  if (!err) return false;
  if (err.code === 20 || err.codeName === "IllegalOperation") return true;
  return (
    typeof err.message === "string" &&
    err.message.includes("Transaction numbers are only allowed on a replica set member or mongos")
  );
}

/**
 * Checks whether the active Mongoose connection supports multi-document transactions.
 */
export function supportsMongoTransactions(): boolean {
  const conn = mongoose.connection as unknown as {
    getClient?: () => {
      topology?: {
        description?: {
          type?: string;
          setName?: string | null;
          servers?: Map<string, { type?: string }>;
        };
      };
    };
  };
  const desc = conn.getClient?.()?.topology?.description;
  if (!desc) return false;
  if (desc.setName) return true;
  if (
    desc.type &&
    ["ReplicaSetWithPrimary", "ReplicaSetNoPrimary", "Sharded"].includes(desc.type)
  ) {
    return true;
  }
  if (desc.servers) {
    for (const srv of desc.servers.values()) {
      if (srv.type && srv.type !== "Standalone" && srv.type !== "Unknown") return true;
    }
  }
  return false;
}

/**
 * Executes work inside a MongoDB replica-set transaction when supported, or runs
 * directly without a session on local standalone MongoDB outside production/staging.
 */
export async function runTransaction<T>(
  work: (session: ClientSession | undefined) => Promise<T>,
  options?: {
    requireReplicaSet?: boolean;
    onStandaloneRollback?: () => Promise<void>;
  },
): Promise<T> {
  const env = process.env.NODE_ENV || "development";
  const allowStandalone =
    !options?.requireReplicaSet && env !== "production" && env !== "staging";

  if (!supportsMongoTransactions() && allowStandalone) {
    try {
      return await work(undefined);
    } catch (error) {
      if (options?.onStandaloneRollback) {
        await options.onStandaloneRollback().catch(() => undefined);
      }
      throw error;
    }
  }

  try {
    return await mongoose.connection.transaction((session) => work(session));
  } catch (error) {
    if (allowStandalone && isStandaloneTransactionError(error)) {
      try {
        return await work(undefined);
      } catch (fallbackError) {
        if (options?.onStandaloneRollback) {
          await options.onStandaloneRollback().catch(() => undefined);
        }
        throw fallbackError;
      }
    }
    throw error;
  }
}
