import { type ArgumentsHost } from '@nestjs/common';
import { FILTER_CATCH_EXCEPTIONS } from '@nestjs/common/constants';

import { type Response } from 'express';

import {
  AuthException,
  AuthExceptionCode,
} from 'src/engine/core-modules/auth/auth.exception';
import { type HttpExceptionHandlerService } from 'src/engine/core-modules/exception-handler/http-exception-handler.service';
import { RouteTriggerRestApiExceptionFilter } from 'src/engine/core-modules/logic-function/logic-function-trigger/triggers/route/exceptions/route-trigger-rest-api-exception-filter';
import {
  RouteTriggerException,
  RouteTriggerExceptionCode,
} from 'src/engine/core-modules/logic-function/logic-function-trigger/triggers/route/exceptions/route-trigger.exception';

describe('RouteTriggerRestApiExceptionFilter', () => {
  const response = {} as Response;
  const host = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  const handleError = jest.fn();
  const filter = new RouteTriggerRestApiExceptionFilter({
    handleError,
  } as unknown as HttpExceptionHandlerService);

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should be registered to catch AuthException as well as RouteTriggerException', () => {
    expect(
      Reflect.getMetadata(
        FILTER_CATCH_EXCEPTIONS,
        RouteTriggerRestApiExceptionFilter,
      ),
    ).toEqual([RouteTriggerException, AuthException]);
  });

  it.each([
    AuthExceptionCode.FORBIDDEN_EXCEPTION,
    AuthExceptionCode.UNAUTHENTICATED,
    AuthExceptionCode.INVALID_INPUT,
    AuthExceptionCode.INVALID_JWT_TOKEN_TYPE,
    AuthExceptionCode.USER_NOT_FOUND,
    AuthExceptionCode.USER_WORKSPACE_NOT_FOUND,
    AuthExceptionCode.WORKSPACE_NOT_FOUND,
    AuthExceptionCode.APPLICATION_NOT_FOUND,
  ])('should answer 401 when token validation fails with %s', (code) => {
    const exception = new AuthException('auth failed', code);

    filter.catch(exception, host);

    expect(handleError).toHaveBeenCalledWith(exception, response, 401);
  });

  it('should answer 500 when auth fails with an internal server error', () => {
    const exception = new AuthException(
      'boom',
      AuthExceptionCode.INTERNAL_SERVER_ERROR,
    );

    filter.catch(exception, host);

    expect(handleError).toHaveBeenCalledWith(exception, response, 500);
  });

  it.each([
    [RouteTriggerExceptionCode.WORKSPACE_NOT_FOUND, 404],
    [RouteTriggerExceptionCode.ROUTE_NOT_FOUND, 404],
    [RouteTriggerExceptionCode.TRIGGER_NOT_FOUND, 404],
    [RouteTriggerExceptionCode.LOGIC_FUNCTION_NOT_FOUND, 404],
    [RouteTriggerExceptionCode.FORBIDDEN_EXCEPTION, 403],
    [RouteTriggerExceptionCode.RATE_LIMIT_EXCEEDED, 429],
    [RouteTriggerExceptionCode.LOGIC_FUNCTION_EXECUTION_ERROR, 500],
    [RouteTriggerExceptionCode.ROUTE_ALREADY_EXIST, 400],
    [RouteTriggerExceptionCode.ROUTE_PATH_ALREADY_EXIST, 400],
  ])('should keep mapping %s to %i', (code, status) => {
    const exception = new RouteTriggerException('route failed', code);

    filter.catch(exception, host);

    expect(handleError).toHaveBeenCalledWith(exception, response, status);
  });
});
