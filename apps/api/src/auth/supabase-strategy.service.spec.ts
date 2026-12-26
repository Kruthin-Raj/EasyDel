import { Test, TestingModule } from '@nestjs/testing';
import { SupabaseStrategy } from './supabase-strategy.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

describe('SupabaseStrategyService', () => {
  let service: SupabaseStrategy;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [SupabaseStrategy, { provide: PrismaService, useValue: {} }],
    }).compile();

    service = module.get<SupabaseStrategy>(SupabaseStrategy);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });
});
