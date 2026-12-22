import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

export const ACCESS_TOKEN_SECURITY = 'access-token';
export const SIGNING_TOKEN_SECURITY = 'signing-token';

/** Builds the OpenAPI document served at /api/docs and exported for the typed web client. */
export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const options = new DocumentBuilder()
    .setTitle('Solara STC Platform API')
    .setDescription(
      [
        'REST API for the Solara STC compliance platform: Super Admin portal, Company Admin portal, field app and customer signing links.',
        '',
        'Authentication: `POST /api/v1/auth/login` returns a short-lived access token (send it as `Authorization: Bearer <token>`).',
        'Web portals receive the refresh token as an httpOnly cookie; the field app receives it in the response body.',
        'Errors share one shape: `{ statusCode, code, message, fieldErrors?, details?, requestId }`.',
        'Money is always integer cents (AUD). Dates are ISO 8601; local display uses the company timezone.',
      ].join('\n'),
    )
    .setVersion('1.0.0')
    .addBearerAuth({ type: 'http', scheme: 'bearer', bearerFormat: 'JWT' }, ACCESS_TOKEN_SECURITY)
    .addApiKey({ type: 'apiKey', in: 'header', name: 'x-signing-token' }, SIGNING_TOKEN_SECURITY)
    .addSecurityRequirements(ACCESS_TOKEN_SECURITY)
    .build();
  return SwaggerModule.createDocument(app, options, {
    operationIdFactory: (controllerKey: string, methodKey: string) => `${controllerKey.replace(/Controller$/, '')}_${methodKey}`,
  });
}
