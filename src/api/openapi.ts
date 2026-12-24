import type { HyperApp } from "@hyper/core";
import { generate, type OpenAPIDoc } from "@hyper/openapi";

type Response = OpenAPIDoc["paths"][string][string]["responses"][string];

const ref = (name: string) => ({ schema: { $ref: `#/components/schemas/${name}` } });

/** An error from this app. */
const fromApp = (description: string): Response => ({
  description,
  content: { "application/problem+json": ref("Problem") },
});

/** An error the Unkey gateway answers with before the request reaches this app. */
const fromGateway = (description: string): Response => ({
  description,
  content: { "application/json": ref("GatewayError") },
});

const fromEither = (description: string): Response => ({
  description,
  content: { ...fromGateway(description).content, ...fromApp(description).content },
});

const ERROR_SCHEMAS = {
  Problem: {
    type: "object",
    description: "RFC 9457 problem details.",
    required: ["type", "title", "status"],
    properties: {
      type: { type: "string" },
      title: { type: "string" },
      status: { type: "integer" },
      detail: { type: "string" },
      instance: { type: "string" },
      code: { type: "string", description: "A stable code to branch on." },
      fix: { type: "string" },
      details: { type: "object" },
    },
  },
  GatewayError: {
    type: "object",
    description: "An error from the Unkey gateway.",
    required: ["meta", "error"],
    properties: {
      meta: { type: "object", properties: { requestId: { type: "string" } } },
      error: {
        type: "object",
        properties: { code: { type: "string" }, message: { type: "string" } },
      },
    },
  },
};

function errorResponses(method: string, path: string): Record<string, Response> {
  return {
    400: fromEither("The request is not valid."),
    401: fromEither("The API key is missing or not valid."),
    403: fromEither("The API key lacks the permission."),
    ...(path.includes("{id}") && { 404: fromApp("There is no such link.") }),
    ...(method === "post" && { 409: fromApp("The slug is taken.") }),
    429: fromGateway("Too many requests. Wait for the seconds in `Retry-After`."),
  };
}

const mapValues = <V, R>(record: Record<string, V>, map: (value: V, key: string) => R) =>
  Object.fromEntries(Object.entries(record).map(([key, value]) => [key, map(value, key)]));

/**
 * Describes the `/v1` API. Hyper writes the routes and schemas. This adds what it leaves out: the
 * bearer key that the Unkey gateway checks, and the error responses.
 */
export function describeApi(api: HyperApp) {
  const doc = generate(api, {
    title: "Hop API",
    version: "1.0.0",
    description: "Create and measure short links. Send an Unkey API key as a bearer token.",
    // The gateway's OpenAPI policy reads 3.0 and 3.1.
    openapiVersion: "3.1.0",
  });
  return {
    ...doc,
    security: [{ unkey: [] }],
    paths: mapValues(doc.paths, (operations, path) =>
      mapValues(operations, (operation, method) => ({
        ...operation,
        responses: {
          ...(method === "delete" ? { 204: { description: "Deleted." } } : operation.responses),
          ...errorResponses(method, path),
        },
      })),
    ),
    components: {
      schemas: { ...doc.components?.schemas, ...ERROR_SCHEMAS },
      securitySchemes: {
        unkey: { type: "http", scheme: "bearer", description: "An Unkey API key." },
      },
    },
  };
}
