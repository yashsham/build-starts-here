/**
 * OpenAPI 3.1 contract for the foundation API.
 *
 * Operations that are intentionally not implemented carry HTTP 501 and an
 * `x-implementation-status` vendor extension. They must never advertise a fake
 * success response.
 */
export const openApiDocument = {
  openapi: "3.1.0",
  info: {
    title: "EDXSO School Influencer Intelligence API",
    version: "0.1.0",
    description:
      "Versioned API foundation. Health and source status are implemented. Discovery endpoints validate requests and return explicit 501 responses until their modules land.",
  },
  servers: [
    {
      url: "/api/v1",
      description: "Same-origin API mounted on the Cloudflare Worker",
    },
  ],
  tags: [
    { name: "System", description: "Health and contract metadata" },
    { name: "Sources", description: "Configured data acquisition channels" },
    { name: "Discovery", description: "Discovery run lifecycle (planned)" },
  ],
  paths: {
    "/health": {
      get: {
        operationId: "getHealth",
        tags: ["System"],
        summary: "Liveness and dependency health",
        responses: {
          "200": {
            description: "Service is healthy or degraded by an optional dependency.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HealthResponse" },
              },
            },
          },
          "503": {
            description: "A required dependency is unavailable.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/HealthResponse" },
              },
            },
          },
        },
      },
    },
    "/sources": {
      get: {
        operationId: "listSources",
        tags: ["Sources"],
        summary: "List configured data sources without claiming availability",
        parameters: [
          { $ref: "#/components/parameters/Limit" },
          { $ref: "#/components/parameters/Offset" },
          {
            name: "kind",
            in: "query",
            required: false,
            schema: {
              type: "string",
              enum: ["demo", "upload", "manual_urls", "licensed_provider"],
            },
          },
          {
            name: "status",
            in: "query",
            required: false,
            schema: {
              type: "string",
              enum: ["available", "not_configured", "configured_unverified", "unavailable"],
            },
          },
        ],
        responses: {
          "200": {
            description: "Paginated source descriptors.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/SourceListResponse" },
              },
            },
          },
          "400": {
            description: "Invalid query parameters.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/discovery": {
      post: {
        operationId: "createDiscoveryRun",
        tags: ["Discovery"],
        summary: "Create a discovery run (contract only in this phase)",
        "x-implementation-status": "not_implemented",
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: false,
            description:
              "Reserved for the run-creation idempotency key. Validated now; not yet persisted.",
            schema: { type: "string", minLength: 8, maxLength: 128 },
          },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: { $ref: "#/components/schemas/CreateDiscoveryRequest" },
            },
          },
        },
        responses: {
          "400": {
            description: "Invalid request body or idempotency key.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
          "501": {
            description:
              "Request validated, but discovery orchestration is not implemented yet. No run is created.",
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/ErrorResponse" },
              },
            },
          },
        },
      },
    },
    "/discovery/{id}": {
      get: {
        operationId: "getDiscoveryRun",
        tags: ["Discovery"],
        summary: "Read one discovery run (planned)",
        "x-implementation-status": "not_implemented",
        parameters: [{ $ref: "#/components/parameters/RunId" }],
        responses: {
          "400": { $ref: "#/components/responses/BadRequest" },
          "501": { $ref: "#/components/responses/NotImplemented" },
        },
      },
    },
    "/discovery/{id}/posts": {
      get: {
        operationId: "listDiscoveryPosts",
        tags: ["Discovery"],
        summary: "List discovered posts for a run (planned)",
        "x-implementation-status": "not_implemented",
        parameters: [
          { $ref: "#/components/parameters/RunId" },
          { $ref: "#/components/parameters/Limit" },
          { $ref: "#/components/parameters/Offset" },
        ],
        responses: {
          "400": { $ref: "#/components/responses/BadRequest" },
          "501": { $ref: "#/components/responses/NotImplemented" },
        },
      },
    },
    "/discovery/{id}/commenters": {
      get: {
        operationId: "listDiscoveryCommenters",
        tags: ["Discovery"],
        summary: "List deduplicated commenters for a run (planned)",
        "x-implementation-status": "not_implemented",
        parameters: [
          { $ref: "#/components/parameters/RunId" },
          { $ref: "#/components/parameters/Limit" },
          { $ref: "#/components/parameters/Offset" },
        ],
        responses: {
          "400": { $ref: "#/components/responses/BadRequest" },
          "501": { $ref: "#/components/responses/NotImplemented" },
        },
      },
    },
    "/discovery/{id}/results": {
      get: {
        operationId: "getDiscoveryResults",
        tags: ["Discovery"],
        summary: "Ranked results with explanations (planned)",
        "x-implementation-status": "not_implemented",
        parameters: [
          { $ref: "#/components/parameters/RunId" },
          { $ref: "#/components/parameters/Limit" },
          { $ref: "#/components/parameters/Offset" },
        ],
        responses: {
          "400": { $ref: "#/components/responses/BadRequest" },
          "501": { $ref: "#/components/responses/NotImplemented" },
        },
      },
    },
    "/openapi.json": {
      get: {
        operationId: "getOpenApiDocument",
        tags: ["System"],
        summary: "Machine-readable API contract",
        responses: {
          "200": { description: "OpenAPI 3.1 document." },
        },
      },
    },
  },
  components: {
    parameters: {
      Limit: {
        name: "limit",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 1, maximum: 100, default: 25 },
      },
      Offset: {
        name: "offset",
        in: "query",
        required: false,
        schema: { type: "integer", minimum: 0, default: 0 },
      },
      RunId: {
        name: "id",
        in: "path",
        required: true,
        schema: {
          type: "string",
          pattern: "^[A-Za-z0-9_-]{1,64}$",
          example: "2f6c1f0e-6f6a-4a0e-9b1a-0f6f8a1c2d3e",
        },
      },
    },
    responses: {
      BadRequest: {
        description: "Validation error.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
          },
        },
      },
      NotImplemented: {
        description: "Module not implemented yet. No fake success is returned.",
        content: {
          "application/json": {
            schema: { $ref: "#/components/schemas/ErrorResponse" },
          },
        },
      },
    },
    schemas: {
      Meta: {
        type: "object",
        required: ["requestId", "timestamp"],
        properties: {
          requestId: { type: "string", minLength: 8, maxLength: 64 },
          timestamp: { type: "string", format: "date-time" },
          pagination: { $ref: "#/components/schemas/Pagination" },
        },
      },
      Pagination: {
        type: "object",
        required: ["limit", "offset", "total", "hasMore", "nextOffset"],
        properties: {
          limit: { type: "integer", minimum: 1, maximum: 100 },
          offset: { type: "integer", minimum: 0 },
          total: { type: "integer", minimum: 0 },
          hasMore: { type: "boolean" },
          nextOffset: { type: ["integer", "null"], minimum: 0 },
        },
      },
      ErrorDetail: {
        type: "object",
        required: ["path", "message"],
        properties: {
          path: { type: "string" },
          message: { type: "string" },
        },
      },
      ErrorResponse: {
        type: "object",
        required: ["error", "meta"],
        properties: {
          error: {
            type: "object",
            required: ["code", "message", "details"],
            properties: {
              code: { type: "string", examples: ["VALIDATION_ERROR"] },
              message: { type: "string" },
              details: {
                type: "array",
                items: { $ref: "#/components/schemas/ErrorDetail" },
              },
            },
          },
          meta: {
            type: "object",
            required: ["requestId", "timestamp"],
            properties: {
              requestId: { type: "string" },
              timestamp: { type: "string", format: "date-time" },
            },
          },
        },
      },
      DependencyHealth: {
        type: "object",
        required: ["name", "status", "configured", "required", "latencyMs", "message"],
        properties: {
          name: { type: "string" },
          status: {
            type: "string",
            enum: ["ok", "degraded", "error", "configured", "not_configured"],
          },
          configured: { type: "boolean" },
          required: { type: "boolean" },
          latencyMs: { type: ["number", "null"] },
          message: { type: ["string", "null"] },
        },
      },
      HealthResponse: {
        type: "object",
        required: ["data", "meta"],
        properties: {
          data: {
            type: "object",
            required: ["status", "checks", "version", "environment", "timestamp"],
            properties: {
              status: {
                type: "string",
                enum: ["ok", "degraded", "unhealthy"],
              },
              checks: {
                type: "array",
                items: { $ref: "#/components/schemas/DependencyHealth" },
              },
              version: { type: "string" },
              environment: {
                type: "string",
                enum: ["development", "test", "production"],
              },
              timestamp: { type: "string", format: "date-time" },
            },
          },
          meta: { $ref: "#/components/schemas/Meta" },
        },
      },
      DataSource: {
        type: "object",
        required: [
          "id",
          "kind",
          "displayName",
          "description",
          "status",
          "capabilities",
          "complianceNote",
          "verification",
        ],
        properties: {
          id: { type: "string" },
          kind: {
            type: "string",
            enum: ["demo", "upload", "manual_urls", "licensed_provider"],
          },
          displayName: { type: "string" },
          description: { type: "string" },
          status: {
            type: "string",
            enum: ["available", "not_configured", "configured_unverified", "unavailable"],
          },
          capabilities: {
            type: "object",
            required: [
              "postSearch",
              "commentRetrieval",
              "profileEnrichment",
              "pagination",
              "completenessReporting",
              "fileImport",
              "manualUrlIntake",
            ],
            properties: {
              postSearch: { $ref: "#/components/schemas/Capability" },
              commentRetrieval: { $ref: "#/components/schemas/Capability" },
              profileEnrichment: { $ref: "#/components/schemas/Capability" },
              pagination: { $ref: "#/components/schemas/Capability" },
              completenessReporting: {
                $ref: "#/components/schemas/Capability",
              },
              fileImport: { $ref: "#/components/schemas/Capability" },
              manualUrlIntake: { $ref: "#/components/schemas/Capability" },
            },
          },
          complianceNote: { type: "string" },
          verification: {
            type: "object",
            required: ["configured", "verification", "lastVerifiedAt", "providerId"],
            properties: {
              configured: { type: "boolean" },
              verification: {
                type: "string",
                enum: ["verified", "unverified", "not_applicable"],
              },
              lastVerifiedAt: { type: ["string", "null"], format: "date-time" },
              providerId: { type: ["string", "null"] },
            },
          },
        },
      },
      Capability: {
        type: "string",
        enum: ["supported", "unsupported", "unknown"],
      },
      SourceListResponse: {
        type: "object",
        required: ["data", "meta"],
        properties: {
          data: {
            type: "array",
            items: { $ref: "#/components/schemas/DataSource" },
          },
          meta: { $ref: "#/components/schemas/Meta" },
        },
      },
      CreateDiscoveryRequest: {
        type: "object",
        required: ["phrase", "source"],
        properties: {
          phrase: { type: "string", minLength: 2, maxLength: 120 },
          source: {
            type: "string",
            enum: ["authorized-provider", "linkedin-urls", "uploaded-dataset", "demo-dataset"],
          },
          postUrls: {
            type: "array",
            maxItems: 50,
            items: { type: "string", format: "uri" },
            description: "Required when source is linkedin-urls.",
          },
          datasetId: {
            type: "string",
            minLength: 1,
            maxLength: 128,
            description: "Required when source is uploaded-dataset.",
          },
          requestedPostLimit: {
            type: "integer",
            minimum: 1,
            maximum: 5,
            default: 5,
          },
        },
      },
    },
  },
} as const;
