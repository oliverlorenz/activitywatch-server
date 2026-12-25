// Stand-in for the library, so the template builds and runs on its own. In a
// generated repository delete this file and import from the real library instead.

export type ExampleCredentials = { baseUrl: string; token: string };
export type Item = { id: string; title: string; createdAt: string };

export class ExampleService {
  public static createInstance(credentials: ExampleCredentials): ExampleService {
    return new ExampleService(credentials);
  }

  constructor(private readonly credentials: ExampleCredentials) {}

  public async listItems(): Promise<Item[]> {
    return await Promise.resolve([this.item('1')]);
  }

  public async getItem(id: string): Promise<Item | undefined> {
    return await Promise.resolve(id === '1' ? this.item(id) : undefined);
  }

  public async createItem(title: string): Promise<Item> {
    return await Promise.resolve({ ...this.item('2'), title });
  }

  private item(id: string): Item {
    return {
      id,
      title: `Item from ${this.credentials.baseUrl}`,
      createdAt: '2026-01-01T00:00:00Z',
    };
  }
}
