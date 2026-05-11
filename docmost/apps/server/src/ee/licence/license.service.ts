import { Injectable, Logger } from '@nestjs/common';
import { InjectKysely } from 'nestjs-kysely';
import { KyselyDB } from '@docmost/db/types/kysely.types';
import { getFeaturesForLicenseType } from './feature-registry';

export interface LicensePayload {
  id: string;
  customerName: string;
  seatCount: number;
  licenseType: 'business' | 'enterprise';
  issuedAt: string;
  expiresAt: string;
  trial: boolean;
}

@Injectable()
export class LicenseService {
  private readonly logger = new Logger(LicenseService.name);
  private cachedLicense: LicensePayload | null = null;
  private cachedLicenseKey: string | null = null;

  constructor(@InjectKysely() private readonly db: KyselyDB) {}

  async getLicenseInfo(workspaceId: string): Promise<LicensePayload | null> {
    const workspace = await this.db
      .selectFrom('workspaces')
      .select(['licenseKey'])
      .where('id', '=', workspaceId)
      .executeTakeFirst();

    if (!workspace?.licenseKey) {
      return null;
    }

    return this.decodeLicense(workspace.licenseKey);
  }

  async activateLicense(
    workspaceId: string,
    licenseKey: string,
  ): Promise<LicensePayload> {
    const payload = this.decodeLicense(licenseKey);
    if (!payload) {
      throw new Error('Invalid license key');
    }

    if (new Date(payload.expiresAt) < new Date()) {
      throw new Error('License has expired');
    }

    await this.db
      .updateTable('workspaces')
      .set({ licenseKey })
      .where('id', '=', workspaceId)
      .execute();

    return payload;
  }

  async removeLicense(workspaceId: string): Promise<void> {
    await this.db
      .updateTable('workspaces')
      .set({ licenseKey: null })
      .where('id', '=', workspaceId)
      .execute();
  }

  isValidEELicense(licenseKey: string): boolean {
    if (!licenseKey) return false;
    const payload = this.decodeLicense(licenseKey);
    if (!payload) return false;
    return new Date(payload.expiresAt) > new Date();
  }

  hasFeature(licenseKey: string, feature: string): boolean {
    const payload = this.decodeLicense(licenseKey);
    if (!payload) return false;
    const features = getFeaturesForLicenseType(payload.licenseType);
    return features.has(feature);
  }

  getFeatures(licenseKey: string): string[] {
    const payload = this.decodeLicense(licenseKey);
    if (!payload) return [];
    const features = getFeaturesForLicenseType(payload.licenseType);
    return [...features];
  }

  getLicenseType(licenseKey: string): string | null {
    const payload = this.decodeLicense(licenseKey);
    return payload?.licenseType ?? null;
  }

  private decodeLicense(licenseKey: string): LicensePayload | null {
    if (licenseKey === this.cachedLicenseKey && this.cachedLicense) {
      return this.cachedLicense;
    }

    try {
      const decoded = Buffer.from(licenseKey, 'base64').toString('utf-8');
      const payload = JSON.parse(decoded) as LicensePayload;

      if (
        !payload.id ||
        !payload.licenseType ||
        !payload.expiresAt ||
        (payload.licenseType !== 'business' && payload.licenseType !== 'enterprise')
      ) {
        return null;
      }

      this.cachedLicenseKey = licenseKey;
      this.cachedLicense = payload;
      return payload;
    } catch {
      return null;
    }
  }
}
