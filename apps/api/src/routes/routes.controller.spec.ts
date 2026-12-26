import { Test, TestingModule } from '@nestjs/testing';
import { RoutesController } from './routes.controller.js';
import { RoutesService } from './routes.service.js';
import { JwtAuthGuard } from '../auth/jwt-auth.guard.js';

describe('RoutesController', () => {
  let controller: RoutesController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [RoutesController],
      providers: [{ provide: RoutesService, useValue: {} }],
    })
      .overrideGuard(JwtAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<RoutesController>(RoutesController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
