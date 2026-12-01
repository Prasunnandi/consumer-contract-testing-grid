/**
 * Bidirectional OpenAPI 3.0 <-> Pact v4 Contract Converter
 * Converts validated OpenAPI 3.0 specifications into consumer-driven Pact v4 contracts
 * with full Pact matchingRules & schema synthesis, and compiles Pact interactions back
 * into compliant OpenAPI 3.0 schemas.
 */

export class OasPactConverter {
  constructor(options = {}) {
    this.defaultConsumer = options.defaultConsumer || 'web-storefront-consumer';
    this.pactSpecVersion = options.pactSpecVersion || '4.0';
  }

  /**
   * Validates that an object represents a valid OpenAPI 3.0.x document.
   * @param {Object} oas
   */
  validateOpenApi(oas) {
    if (!oas || typeof oas !== 'object') {
      throw new Error('OpenAPI document must be a non-null object');
    }
    if (!oas.openapi || !String(oas.openapi).startsWith('3.0')) {
      throw new Error(`Unsupported OpenAPI version "${oas.openapi}"; expected 3.0.x`);
    }
    if (!oas.info || !oas.info.title) {
      throw new Error('OpenAPI document must include info.title');
    }
    if (!oas.paths || typeof oas.paths !== 'object' || Object.keys(oas.paths).length === 0) {
      throw new Error('OpenAPI document must define at least one path');
    }
    return true;
  }

  /**
   * Resolves local JSON Reference ($ref) within components/schemas.
   */
  _resolveSchema(schema, components = {}, visited = new Set()) {
    if (!schema || typeof schema !== 'object') return {};

    if (schema.$ref) {
      const refPath = schema.$ref;
      if (visited.has(refPath)) {
        return { type: 'object', description: `Circular reference to ${refPath}` };
      }
      const nextVisited = new Set(visited);
      nextVisited.add(refPath);

      const parts = refPath.replace(/^#\//, '').split('/');
      let target = { components };
      for (const part of parts) {
        target = target?.[part];
      }
      if (!target) {
        throw new Error(`Unresolvable OpenAPI $ref: ${refPath}`);
      }
      return this._resolveSchema(target, components, nextVisited);
    }

    if (schema.allOf && Array.isArray(schema.allOf)) {
      const merged = { type: 'object', properties: {}, required: [] };
      for (const sub of schema.allOf) {
        const resolved = this._resolveSchema(sub, components, visited);
        Object.assign(merged.properties, resolved.properties || {});
        if (Array.isArray(resolved.required)) {
          merged.required.push(...resolved.required);
        }
      }
      return merged;
    }

    return schema;
  }

  /**
   * Synthesizes an example payload + Pact matchingRules from an OpenAPI schema.
   */
  _synthesizeBodyAndMatchers(schema, components = {}, jsonPath = '$', matchers = {}, visited = new Set()) {
    const resolved = this._resolveSchema(schema, components, visited);

    if (resolved.example !== undefined) {
      matchers[jsonPath] = { matchers: [{ match: typeof resolved.example === 'number' ? 'number' : 'type' }] };
      return resolved.example;
    }

    switch (resolved.type) {
      case 'object': {
        const obj = {};
        const props = resolved.properties || {};
        for (const [key, propSchema] of Object.entries(props)) {
          const nextVisited = schema.$ref ? new Set([...visited, schema.$ref]) : visited;
          obj[key] = this._synthesizeBodyAndMatchers(
            propSchema,
            components,
            `${jsonPath}.${key}`,
            matchers,
            nextVisited
          );
        }
        return obj;
      }

      case 'array': {
        const itemSchema = resolved.items || { type: 'string' };
        matchers[jsonPath] = { matchers: [{ match: 'type', min: resolved.minItems || 1 }] };
        const sampleItem = this._synthesizeBodyAndMatchers(
          itemSchema,
          components,
          `${jsonPath}[*]`,
          matchers,
          visited
        );
        return [sampleItem];
      }

      case 'integer': {
        matchers[jsonPath] = { matchers: [{ match: 'integer' }] };
        return resolved.default ?? 42;
      }

      case 'number': {
        matchers[jsonPath] = { matchers: [{ match: 'decimal' }] };
        return resolved.default ?? 99.95;
      }

      case 'boolean': {
        matchers[jsonPath] = { matchers: [{ match: 'type' }] };
        return resolved.default ?? true;
      }

      case 'string':
      default: {
        if (Array.isArray(resolved.enum) && resolved.enum.length > 0) {
          const regex = `^(${resolved.enum.join('|')})$`;
          matchers[jsonPath] = { matchers: [{ match: 'regex', regex }] };
          return resolved.enum[0];
        }
        if (resolved.format === 'uuid') {
          matchers[jsonPath] = {
            matchers: [{ match: 'regex', regex: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' }],
          };
          return '550e8400-e29b-41d4-a716-446655440000';
        }
        if (resolved.format === 'date-time') {
          matchers[jsonPath] = {
            matchers: [{ match: 'datetime', format: "yyyy-MM-dd'T'HH:mm:ss'Z'" }],
          };
          return '2026-12-11T10:30:00Z';
        }
        if (resolved.format === 'email') {
          matchers[jsonPath] = {
            matchers: [{ match: 'regex', regex: '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$' }],
          };
          return 'billing@enterprise.example';
        }
        if (resolved.pattern) {
          matchers[jsonPath] = { matchers: [{ match: 'regex', regex: resolved.pattern }] };
        } else {
          matchers[jsonPath] = { matchers: [{ match: 'type' }] };
        }
        return resolved.default ?? 'sample-string';
      }
    }
  }

  /**
   * Builds concrete example path and path matchingRules from OAS template like /orders/{orderId}
   */
  _buildPathAndMatchers(pathTemplate, parameters = []) {
    const pathMatchers = {};
    let concretePath = pathTemplate;

    const pathParams = parameters.filter((p) => p.in === 'path');
    for (const param of pathParams) {
      const sampleVal = param.example || (param.schema?.type === 'integer' ? '1001' : 'item-1001');
      concretePath = concretePath.replace(`{${param.name}}`, String(sampleVal));
    }

    if (pathParams.length > 0) {
      const regexPattern = '^' + pathTemplate.replace(/\{[^}]+\}/g, '[^/]+') + '$';
      pathMatchers.$ = { matchers: [{ match: 'regex', regex: regexPattern }] };
    }

    const query = {};
    for (const qParam of parameters.filter((p) => p.in === 'query')) {
      const val = qParam.example ?? (qParam.schema?.type === 'integer' ? '10' : 'active');
      query[qParam.name] = [String(val)];
    }

    return { concretePath, pathMatchers, query };
  }

  /**
   * Converts an OpenAPI 3.0 specification into a Pact v4 contract.
   * @param {Object} oas - OpenAPI 3.0 specification object
   * @param {Object} [opts] - Consumer/provider overrides
   * @returns {Object} Pact v4 contract JSON
   */
  convertOasToPact(oas, opts = {}) {
    this.validateOpenApi(oas);

    const consumerName = opts.consumer || oas['x-pact-consumer'] || this.defaultConsumer;
    const providerName = opts.provider || oas.info.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const components = oas.components || {};
    const interactions = [];

    const httpMethods = ['get', 'post', 'put', 'patch', 'delete'];

    for (const [pathTemplate, pathItem] of Object.entries(oas.paths)) {
      const sharedParams = pathItem.parameters || [];

      for (const method of httpMethods) {
        const operation = pathItem[method];
        if (!operation) continue;

        const mergedParams = [...sharedParams, ...(operation.parameters || [])];
        const { concretePath, pathMatchers, query } = this._buildPathAndMatchers(pathTemplate, mergedParams);

        // Request setup
        const request = {
          method: method.toUpperCase(),
          path: concretePath,
        };
        if (Object.keys(query).length > 0) {
          request.query = query;
        }
        const requestMatchers = {};
        if (Object.keys(pathMatchers).length > 0) {
          requestMatchers.path = pathMatchers.$;
        }

        const reqJsonSchema = operation.requestBody?.content?.['application/json']?.schema;
        if (reqJsonSchema) {
          const bodyMatchers = {};
          const reqBody = this._synthesizeBodyAndMatchers(reqJsonSchema, components, '$', bodyMatchers);
          request.headers = { 'Content-Type': 'application/json' };
          request.body = { content: reqBody, contentType: 'application/json', encoded: false };
          requestMatchers.body = bodyMatchers;
        }

        if (Object.keys(requestMatchers).length > 0) {
          request.matchingRules = requestMatchers;
        }

        // Convert each defined response status code into a separate Pact interaction
        const responses = operation.responses || {};
        for (const [statusCode, respDef] of Object.entries(responses)) {
          const numericStatus = Number(statusCode);
          if (Number.isNaN(numericStatus)) continue;

          const response = { status: numericStatus };
          const respJsonSchema = respDef.content?.['application/json']?.schema;

          if (respJsonSchema) {
            const respBodyMatchers = {};
            const respBody = this._synthesizeBodyAndMatchers(respJsonSchema, components, '$', respBodyMatchers);
            response.headers = { 'Content-Type': 'application/json' };
            response.body = { content: respBody, contentType: 'application/json', encoded: false };
            response.matchingRules = { body: respBodyMatchers };
          }

          interactions.push({
            type: 'Synchronous/HTTP',
            description: `${operation.operationId || `${method.toUpperCase()} ${pathTemplate}`} (${numericStatus})`,
            providerStates: [
              {
                name: `${operation.summary || pathTemplate} expects status ${numericStatus}`,
                params: { pathTemplate, status: numericStatus },
              },
            ],
            request,
            response,
          });
        }
      }
    }

    return {
      consumer: { name: consumerName },
      provider: { name: providerName },
      interactions,
      metadata: {
        pactSpecification: { version: this.pactSpecVersion },
        sourceOpenApi: {
          title: oas.info.title,
          version: oas.info.version || '1.0.0',
          openapi: oas.openapi,
        },
      },
    };
  }

  /**
   * Infers an OpenAPI JSON schema from a concrete Pact payload value & matchingRules.
   */
  _inferSchemaFromSample(value, path = '$', matchingRules = {}) {
    if (value === null || value === undefined) return { type: 'string', nullable: true };

    const ruleEntry = matchingRules[path]?.matchers?.[0];

    if (Array.isArray(value)) {
      const firstItem = value.length > 0 ? value[0] : 'item';
      return {
        type: 'array',
        items: this._inferSchemaFromSample(firstItem, `${path}[*]`, matchingRules),
      };
    }

    if (typeof value === 'object') {
      const properties = {};
      const required = [];
      for (const [k, v] of Object.entries(value)) {
        properties[k] = this._inferSchemaFromSample(v, `${path}.${k}`, matchingRules);
        required.push(k);
      }
      return { type: 'object', required, properties };
    }

    if (typeof value === 'number') {
      if (ruleEntry?.match === 'integer' || Number.isInteger(value)) {
        return { type: 'integer', example: value };
      }
      return { type: 'number', example: value };
    }

    if (typeof value === 'boolean') {
      return { type: 'boolean', example: value };
    }

    const schema = { type: 'string', example: String(value) };
    if (ruleEntry?.match === 'datetime') schema.format = 'date-time';
    if (ruleEntry?.regex && ruleEntry.regex.includes('[0-9a-f]{8}')) schema.format = 'uuid';
    if (ruleEntry?.regex && ruleEntry.regex.includes('@')) schema.format = 'email';
    return schema;
  }

  /**
   * Converts a Pact v4 contract back into an OpenAPI 3.0 specification.
   * @param {Object} pact
   * @returns {Object} OpenAPI 3.0 JSON specification
   */
  convertPactToOas(pact) {
    if (!pact || !Array.isArray(pact.interactions)) {
      throw new Error('Invalid Pact contract: missing interactions array');
    }

    const paths = {};
    const schemas = {};

    for (const inter of pact.interactions) {
      const req = inter.request || {};
      const res = inter.response || {};
      const method = (req.method || 'GET').toLowerCase();

      // Reconstruct template path if stored in providerStates params, else keep raw path
      const templatePath = inter.providerStates?.[0]?.params?.pathTemplate || req.path || '/';
      if (!paths[templatePath]) paths[templatePath] = {};

      if (!paths[templatePath][method]) {
        paths[templatePath][method] = {
          summary: inter.description,
          operationId: `${method}_${templatePath.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_|_$/g, '')}`,
          responses: {},
        };

        // Extract path parameters
        const templateVars = [...templatePath.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]);
        const parameters = templateVars.map((name) => ({
          name,
          in: 'path',
          required: true,
          schema: { type: 'string' },
        }));

        if (req.query) {
          for (const [qName, qVals] of Object.entries(req.query)) {
            parameters.push({
              name: qName,
              in: 'query',
              required: false,
              schema: { type: 'string' },
              example: Array.isArray(qVals) ? qVals[0] : qVals,
            });
          }
        }
        if (parameters.length > 0) {
          paths[templatePath][method].parameters = parameters;
        }

        // Request body schema inference
        const reqBodyContent = req.body?.content !== undefined ? req.body.content : req.body;
        if (reqBodyContent !== undefined) {
          const reqSchemaName = `${paths[templatePath][method].operationId}_Request`;
          schemas[reqSchemaName] = this._inferSchemaFromSample(
            reqBodyContent,
            '$',
            req.matchingRules?.body || {}
          );
          paths[templatePath][method].requestBody = {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: `#/components/schemas/${reqSchemaName}` },
              },
            },
          };
        }
      }

      // Response schema inference
      const statusStr = String(res.status || 200);
      const respBodyContent = res.body?.content !== undefined ? res.body.content : res.body;
      const responseEntry = {
        description: inter.description || `HTTP ${statusStr} response`,
      };

      if (respBodyContent !== undefined) {
        const respSchemaName = `${paths[templatePath][method].operationId}_${statusStr}_Response`;
        schemas[respSchemaName] = this._inferSchemaFromSample(
          respBodyContent,
          '$',
          res.matchingRules?.body || {}
        );
        responseEntry.content = {
          'application/json': {
            schema: { $ref: `#/components/schemas/${respSchemaName}` },
          },
        };
      }

      paths[templatePath][method].responses[statusStr] = responseEntry;
    }

    return {
      openapi: '3.0.3',
      info: {
        title: pact.provider?.name || 'converted-provider-api',
        version: pact.metadata?.sourceOpenApi?.version || '1.0.0',
        description: `Generated bidirectionally from Pact v4 contract for consumer ${pact.consumer?.name || 'unknown'}`,
      },
      paths,
      components: { schemas },
    };
  }
}

/**
 * Self-contained automated unit tests
 */
export function runOasPactVerification() {
  console.log('[OasPactConverter] Running bidirectional OAS <-> Pact test suite...');

  const sampleOas = {
    openapi: '3.0.3',
    info: { title: 'Order Management API', version: '2.1.0' },
    paths: {
      '/api/v1/orders/{orderId}': {
        get: {
          operationId: 'getOrderById',
          summary: 'Fetch Order Details',
          parameters: [
            { name: 'orderId', in: 'path', required: true, example: 'ORD-9921', schema: { type: 'string' } },
            { name: 'includeItems', in: 'query', example: 'true', schema: { type: 'string' } },
          ],
          responses: {
            '200': {
              description: 'Order found',
              content: {
                'application/json': {
                  schema: { $ref: '#/components/schemas/Order' },
                },
              },
            },
            '404': {
              description: 'Order not found',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      errorCode: { type: 'string', enum: ['ORDER_NOT_FOUND'] },
                      message: { type: 'string' },
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
    components: {
      schemas: {
        Order: {
          type: 'object',
          properties: {
            id: { type: 'string', format: 'uuid' },
            totalAmount: { type: 'number' },
            itemCount: { type: 'integer' },
            createdAt: { type: 'string', format: 'date-time' },
            customerEmail: { type: 'string', format: 'email' },
          },
        },
      },
    },
  };

  const converter = new OasPactConverter({ defaultConsumer: 'checkout-portal' });

  // 1. OAS -> Pact conversion
  const pact = converter.convertOasToPact(sampleOas);
  if (pact.interactions.length !== 2) {
    throw new Error(`Expected 2 interactions (200 & 404), got ${pact.interactions.length}`);
  }
  const okInter = pact.interactions.find((i) => i.response.status === 200);
  if (!okInter || okInter.request.path !== '/api/v1/orders/ORD-9921') {
    throw new Error('Path parameter substitution failed');
  }
  if (!okInter.response.matchingRules?.body?.['$.id']?.matchers?.[0]?.regex) {
    throw new Error('Expected UUID regex matcher in response matchingRules');
  }
  console.log('  [PASS] OpenAPI 3.0 -> Pact v4 synthesis & matchingRules verified');

  // 2. Pact -> OAS reverse conversion
  const reconstructedOas = converter.convertPactToOas(pact);
  converter.validateOpenApi(reconstructedOas);
  const pathObj = reconstructedOas.paths['/api/v1/orders/{orderId}']?.get;
  if (!pathObj || !pathObj.responses['200'] || !pathObj.responses['404']) {
    throw new Error('Reverse Pact -> OAS missing operations or status responses');
  }
  const respSchemas = Object.keys(reconstructedOas.components.schemas);
  if (respSchemas.length < 2) {
    throw new Error('Reverse conversion failed to extract reusable component schemas');
  }
  console.log('  [PASS] Pact v4 -> OpenAPI 3.0 reverse schema inference verified');
  console.log('[OasPactConverter] All bidirectional conversion assertions passed.');
  return true;
}

if (process.argv[1] && process.argv[1].endsWith('oasToPact.js')) {
  runOasPactVerification();
}
