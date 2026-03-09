import AWS from 'aws-sdk';
import { config } from './config.js';
import { logger } from './logger.js';

const s3 = new AWS.S3({
  region: config.aws.region,
  accessKeyId: config.aws.accessKeyId,
  secretAccessKey: config.aws.secretAccessKey,
});

export async function uploadDocument(key: string, body: Buffer, contentType: string): Promise<void> {
  try {
    await s3.putObject({
      Bucket: config.aws.s3BucketName,
      Key: key,
      Body: body,
      ContentType: contentType,
      ServerSideEncryption: 'AES256',
    }).promise();
    logger.info({ key }, 'Document uploaded to S3');
  } catch (err) {
    logger.error({ err, key }, 'S3 upload failed');
    throw new Error('Failed to upload document');
  }
}

export async function getDocument(key: string): Promise<Buffer> {
  try {
    const result = await s3.getObject({
      Bucket: config.aws.s3BucketName,
      Key: key,
    }).promise();
    return result.Body as Buffer;
  } catch (err) {
    logger.error({ err, key }, 'S3 download failed');
    throw new Error('Failed to retrieve document');
  }
}
