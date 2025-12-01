/**
 * LRU Cache with TTL support
 * Used for in-memory caching with automatic eviction based on size and time-to-live
 */

interface LRUNode<K, V> {
  key: K;
  value: V;
  expiresAt: number | null;
  prev: LRUNode<K, V> | null;
  next: LRUNode<K, V> | null;
}

export interface LRUCacheOptions {
  max: number;
  ttlMs: number;
}

export class LRUCache<K, V> {
  private max: number;
  private ttlMs: number;
  private cache: Map<K, LRUNode<K, V>>;
  private head: LRUNode<K, V> | null;
  private tail: LRUNode<K, V> | null;

  constructor(options: LRUCacheOptions) {
    this.max = Math.max(1, options.max);
    this.ttlMs = Math.max(0, options.ttlMs);
    this.cache = new Map();
    this.head = null;
    this.tail = null;
  }

  get(key: K): V | undefined {
    const node = this.cache.get(key);
    if (!node) {
      return(undefined);
    }

    // Check if expired
    if (node.expiresAt !== null && node.expiresAt < Date.now()) {
      this.delete(key);
      return(undefined);
    }

    // Move to head (most recently used)
    this.moveToHead(node);
    return(node.value);
  }

  set(key: K, value: V): void {
    const existingNode = this.cache.get(key);

    if (existingNode) {
      // Update value and move to head
      existingNode.value = value;
      existingNode.expiresAt = this.ttlMs > 0 ? Date.now() + this.ttlMs : null;
      this.moveToHead(existingNode);
      return;
    }

    // Create new node
    const newNode: LRUNode<K, V> = {
      key,
      value,
      expiresAt: this.ttlMs > 0 ? Date.now() + this.ttlMs : null,
      prev: null,
      next: null
    };

    // Add to cache and head
    this.cache.set(key, newNode);
    this.addToHead(newNode);

    // Evict if over limit
    if (this.cache.size > this.max) {
      this.evictLRU();
    }
  }

  delete(key: K): void {
    const node = this.cache.get(key);
    if (!node) {
      return;
    }

    this.removeNode(node);
    this.cache.delete(key);
  }

  clear(): void {
    this.cache.clear();
    this.head = null;
    this.tail = null;
  }

  has(key: K): boolean {
    const node = this.cache.get(key);
    if (!node) {
      return(false);
    }

    // Check if expired
    if (node.expiresAt !== null && node.expiresAt < Date.now()) {
      this.delete(key);
      return(false);
    }

    return(true);
  }

  size(): number {
    // Clean up expired entries
    this.cleanExpired();
    return(this.cache.size);
  }

  private moveToHead(node: LRUNode<K, V>): void {
    if (node === this.head) {
      return;
    }

    this.removeNode(node);
    this.addToHead(node);
  }

  private addToHead(node: LRUNode<K, V>): void {
    if (!this.head) {
      this.head = node;
      this.tail = node;
      return;
    }

    node.next = this.head;
    node.prev = null;
    this.head.prev = node;
    this.head = node;
  }

  private removeNode(node: LRUNode<K, V>): void {
    if (node.prev) {
      node.prev.next = node.next;
    } else {
      this.head = node.next;
    }

    if (node.next) {
      node.next.prev = node.prev;
    } else {
      this.tail = node.prev;
    }

    node.prev = null;
    node.next = null;
  }

  private evictLRU(): void {
    if (!this.tail) {
      return;
    }

    const lruKey = this.tail.key;
    this.delete(lruKey);
  }

  private cleanExpired(): void {
    const now = Date.now();
    const expiredKeys: K[] = [];

    for (const [key, node] of this.cache.entries()) {
      if (node.expiresAt !== null && node.expiresAt < now) {
        expiredKeys.push(key);
      }
    }

    for (const key of expiredKeys) {
      this.delete(key);
    }
  }
}



