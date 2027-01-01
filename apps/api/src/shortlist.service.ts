import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Assessment } from './campaign-input.js';
import { PrismaService } from './prisma.service.js';

@Injectable()
export class ShortlistService {
  constructor(private readonly prisma: PrismaService) {}

  async replace(campaignId: string, companyIds: string[]): Promise<void> {
    const wanted = [...new Set(companyIds)];
    await this.prisma.$transaction(async (tx) => {
      // Requests for one campaign take turns until they commit. Otherwise two lists that
      // are saved at the same time could mix.
      const locked = await tx.$queryRaw<unknown[]>`
        SELECT id FROM "Campaign" WHERE id = ${campaignId} FOR UPDATE`;
      if (locked.length === 0)
        throw new NotFoundException('Campaign not found');

      const results = await tx.campaignResult.findMany({
        where: { campaignId, companyId: { in: wanted } },
        select: { companyId: true },
      });
      const found = new Set(results.map(({ companyId }) => companyId));
      const unknown = wanted.filter((companyId) => !found.has(companyId));
      if (unknown.length > 0) {
        throw new BadRequestException(
          `Not a result of this campaign: ${unknown.join(', ')}`,
        );
      }

      await tx.shortlistItem.deleteMany({ where: { campaignId } });
      await tx.shortlistItem.createMany({
        data: wanted.map((companyId) => ({ campaignId, companyId })),
        skipDuplicates: true,
      });
    });
  }

  // Not for the sample, whose companies are invented.
  async assess(campaignId: string, companyId: string, assessment: Assessment) {
    const id = { campaignId, companyId };
    const candidate = await this.prisma.shortlistItem.findUnique({
      where: {
        campaignId_companyId: id,
        result: { campaign: { source: { not: 'sample' } } },
      },
    });
    if (!candidate) {
      throw new NotFoundException(
        'Not an imported company on the shortlist of this campaign',
      );
    }
    return this.prisma.assessment.upsert({
      where: { campaignId_companyId: id },
      create: { ...id, ...assessment },
      update: assessment,
    });
  }
}
