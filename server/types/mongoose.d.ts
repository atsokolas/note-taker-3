// What a schema may say about who can open its records (server/models/tenant.js).
import 'mongoose';

declare module 'mongoose' {
  interface SchemaOptions {
    addressedBy?: Array<string | Record<string, unknown>>;
  }
}
