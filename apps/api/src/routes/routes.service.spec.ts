import { Test, TestingModule } from '@nestjs/testing';
import { RoutesService } from './routes.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('RoutesService', () => {
  let service: RoutesService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [RoutesService, { provide: PrismaService, useValue: {} }],
    }).compile();

    service = module.get<RoutesService>(RoutesService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
