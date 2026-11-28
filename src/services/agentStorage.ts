import type {
  AgentChatSession,
  AgentDocument,
  AgentKnowledgeItem,
  AgentTrainingProfile,
} from '../types/reqlens';

const DB_NAME = 'reqlens_agent_workspace';
const DB_VERSION = 2;
const STORES = {
  chats: 'agent_chats',
  documents: 'agent_documents',
  knowledge: 'agent_knowledge',
  training: 'agent_training',
} as const;

type StoreName = (typeof STORES)[keyof typeof STORES];

const memoryFallback: Record<StoreName, Map<string, unknown>> = {
  agent_chats: new Map(),
  agent_documents: new Map(),
  agent_knowledge: new Map(),
  agent_training: new Map(),
};

const DEFAULT_TRAINING_PROFILE: AgentTrainingProfile = {
  persona: 'general_pro',
  customInstructions: '',
  updatedAt: '',
};

function openAgentDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORES.chats)) {
          db.createObjectStore(STORES.chats, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.documents)) {
          db.createObjectStore(STORES.documents, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.knowledge)) {
          db.createObjectStore(STORES.knowledge, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORES.training)) {
          db.createObjectStore(STORES.training, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getAllFromStore<T>(storeName: StoreName): Promise<T[]> {
  const db = await openAgentDb();
  if (!db) {
    return Array.from(memoryFallback[storeName].values()) as T[];
  }
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readonly');
      const store = tx.objectStore(storeName);
      const req = store.getAll();
      req.onsuccess = () => {
        db.close();
        resolve((req.result as T[]) || []);
      };
      req.onerror = () => {
        db.close();
        resolve(Array.from(memoryFallback[storeName].values()) as T[]);
      };
    } catch {
      db.close();
      resolve(Array.from(memoryFallback[storeName].values()) as T[]);
    }
  });
}

async function putInStore<T extends { id: string }>(storeName: StoreName, item: T): Promise<void> {
  memoryFallback[storeName].set(item.id, item);
  const db = await openAgentDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

async function deleteFromStore(storeName: StoreName, id: string): Promise<void> {
  memoryFallback[storeName].delete(id);
  const db = await openAgentDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

export const agentStorage = {
  async listChats(): Promise<AgentChatSession[]> {
    const items = await getAllFromStore<AgentChatSession>(STORES.chats);
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  },

  async saveChat(session: AgentChatSession): Promise<void> {
    await putInStore(STORES.chats, session);
  },

  async deleteChat(id: string): Promise<void> {
    await deleteFromStore(STORES.chats, id);
  },

  async listDocuments(): Promise<AgentDocument[]> {
    const items = await getAllFromStore<AgentDocument>(STORES.documents);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveDocument(doc: AgentDocument): Promise<void> {
    await putInStore(STORES.documents, doc);
  },

  async deleteDocument(id: string): Promise<void> {
    await deleteFromStore(STORES.documents, id);
  },

  async listKnowledge(): Promise<AgentKnowledgeItem[]> {
    const items = await getAllFromStore<AgentKnowledgeItem>(STORES.knowledge);
    return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async saveKnowledge(item: AgentKnowledgeItem): Promise<void> {
    await putInStore(STORES.knowledge, item);
  },

  async deleteKnowledge(id: string): Promise<void> {
    await deleteFromStore(STORES.knowledge, id);
  },

  async getTrainingProfile(): Promise<AgentTrainingProfile> {
    const records = await getAllFromStore<AgentTrainingProfile & { id: string }>(STORES.training);
    const found = records.find((r) => r.id === 'default');
    return found
      ? {
          persona: found.persona,
          customInstructions: found.customInstructions,
          updatedAt: found.updatedAt,
        }
      : DEFAULT_TRAINING_PROFILE;
  },

  async saveTrainingProfile(profile: AgentTrainingProfile): Promise<void> {
    await putInStore(STORES.training, { id: 'default', ...profile });
  },
};

