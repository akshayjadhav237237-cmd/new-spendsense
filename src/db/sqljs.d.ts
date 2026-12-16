declare module 'sql.js' {
  export interface SqlJsDatabase {
    run(sql: string, params?: any[]): void;
    exec(sql: string): { columns: string[]; values: any[][] }[];
    prepare(sql: string): {
      bind(values: any[]): void;
      step(): boolean;
      getAsObject(): Record<string, any>;
      free(): void;
    };
    export(): Uint8Array;
    close(): void;
  }

  export interface SqlJsStatic {
    Database: new (data?: ArrayBuffer | Uint8Array) => SqlJsDatabase;
  }

  export default function initSqlJs(config?: any): Promise<SqlJsStatic>;
}
