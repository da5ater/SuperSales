import { Test } from '@nestjs/testing';

import {
  DEFAULT_API_KEY_NAME,
  DEFAULT_API_URL_NAME,
  DEFAULT_APP_ACCESS_TOKEN_NAME,
} from 'twenty-shared/application';

import {
  CALCULATOR_APP_ID,
  CALCULATOR_FUNCTION_ID,
} from 'src/engine/core-modules/logic-function/logic-function-executor/area-price-calculator.constants';
import { LogicFunctionExecutorService } from 'src/engine/core-modules/logic-function/logic-function-executor/logic-function-executor.service';
import { LogicFunctionExecutionMode } from 'src/engine/metadata-modules/logic-function/logic-function.entity';

describe('logic function execution identity', () => {
  const run = async (application: string, fn: string) => {
    const execute = jest
      .fn()
      .mockResolvedValue({ status: 'SUCCESS', logs: '' });
    const generateApplicationAccessToken = jest
      .fn()
      .mockResolvedValue({ token: 'issued' });
    const find = jest.fn().mockResolvedValue([]);
    const module = await Test.createTestingModule({
      providers: [LogicFunctionExecutorService],
    })
      .useMocker(() => ({
        generateApplicationAccessToken,
        find,
        get: () => 'https://example.invalid',
        getCurrentDriver: () => ({ execute }),
        tokenBucketThrottleOrThrow: jest.fn(),
        getOrRecompute: () => ({
          flatLogicFunctionMaps: {
            universalIdentifierById: { job: fn },
            byUniversalIdentifier: {
              [fn]: {
                id: 'job',
                applicationId: 'app',
                universalIdentifier: fn,
                timeoutSeconds: 60,
              },
            },
          },
          flatApplicationMaps: {
            byId: {
              app: {
                id: 'app',
                universalIdentifier: application,
                applicationRegistrationId: 'registered',
              },
            },
          },
          applicationVariableMaps: {
            universalIdentifiersByApplicationId: { app: ['variable'] },
            byUniversalIdentifier: {
              variable: { key: 'APP_VARIABLE', value: 'ordinary' },
            },
          },
        }),
        writeLogs: jest.fn().mockResolvedValue(undefined),
        publish: jest.fn(),
        createContext: () => ({ insertWorkspaceEvent: jest.fn() }),
        isBillingEnabled: () => false,
        emitCustomBatchEvent: jest.fn(),
      }))
      .compile();

    await module.get(LogicFunctionExecutorService).execute({
      logicFunctionId: 'job',
      workspaceId: 'workspace',
      userId: 'person',
      userWorkspaceId: 'seat',
      payload: { areaPriceCalculator: true },
      executionMode: LogicFunctionExecutionMode.LIVE,
    });

    return { execute, generateApplicationAccessToken, find };
  };

  it('supplies only the calculator identity to the registered function', async () => {
    const { execute, generateApplicationAccessToken, find } = await run(
      CALCULATOR_APP_ID,
      CALCULATOR_FUNCTION_ID,
    );

    expect(generateApplicationAccessToken).toHaveBeenCalledWith({
      workspaceId: 'workspace',
      applicationId: 'app',
      areaPriceCalculator: true,
    });
    expect(find).not.toHaveBeenCalled();
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({
        env: {
          [DEFAULT_API_URL_NAME]: 'https://example.invalid',
          [DEFAULT_APP_ACCESS_TOKEN_NAME]: 'issued',
          [DEFAULT_API_KEY_NAME]: 'issued',
          APPLICATION_ID: 'app',
        },
      }),
    );
  });

  it.each([
    [CALCULATOR_APP_ID, 'another-job'],
    ['another-app', CALCULATOR_FUNCTION_ID],
  ])(
    'retains the ordinary identity for %s %s regardless of payload',
    async (app, fn) => {
      const { execute, generateApplicationAccessToken } = await run(app, fn);

      expect(generateApplicationAccessToken).toHaveBeenCalledWith({
        workspaceId: 'workspace',
        applicationId: 'app',
        userId: 'person',
        userWorkspaceId: 'seat',
      });
      expect(execute).toHaveBeenCalledWith(
        expect.objectContaining({
          env: expect.objectContaining({ APP_VARIABLE: 'ordinary' }),
        }),
      );
    },
  );
});
