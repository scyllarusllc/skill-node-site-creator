import {randomUUID} from 'node:crypto';
import {S3Client,PutObjectCommand,HeadObjectCommand,GetObjectCommand,DeleteObjectCommand,ListObjectsV2Command} from '@aws-sdk/client-s3';
import {getSignedUrl} from '@aws-sdk/s3-request-presigner';
import {MAX_PHOTO_BYTES} from './public/submission.js';
import {normalizePhoto} from './media.mjs';

const invalid=()=>Object.assign(new Error('invalid_photo'),{status:400});
export function r2Media(config,local) {
  const {accountId,bucket,accessKeyId,secretAccessKey,publicBaseUrl,endpoint}=config;
  if(!accountId||!bucket||!accessKeyId||!secretAccessKey||!publicBaseUrl)throw Error('Incomplete R2 configuration');
  const client=new S3Client({region:'auto',endpoint:endpoint||`https://${accountId}.r2.cloudflarestorage.com`,forcePathStyle:Boolean(endpoint),credentials:{accessKeyId,secretAccessKey}});
  const remote=name=>/^r2-[a-f0-9-]{36}\.webp$/.test(name||'');
  const key=name=>'photos/'+name;
  const publicUrl=name=>publicBaseUrl.replace(/\/$/,'')+'/'+key(name);
  return {
    enabled:true,publicUrl,
    async checkCors(origin) {
      try {
        const target=(endpoint||`https://${accountId}.r2.cloudflarestorage.com`).replace(/\/$/,'')+'/'+bucket+'/staging/cors-check.webp';
        const response=await fetch(target,{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'PUT','Access-Control-Request-Headers':'content-type'},signal:AbortSignal.timeout(5000)});
        return response.ok&&response.headers.get('access-control-allow-origin')===origin&&/\bPUT\b/i.test(response.headers.get('access-control-allow-methods')||'');
      } catch {return false;}
    },
    async testConnection() {
      const stagingKey='staging/config-test-'+randomUUID()+'.txt';
      let deleted=false;
      try {
        await client.send(new PutObjectCommand({Bucket:bucket,Key:stagingKey,Body:Buffer.from('ok'),ContentType:'text/plain'}));
        await client.send(new HeadObjectCommand({Bucket:bucket,Key:stagingKey}));
        await client.send(new DeleteObjectCommand({Bucket:bucket,Key:stagingKey}));deleted=true;
      } finally {if(!deleted)await client.send(new DeleteObjectCommand({Bucket:bucket,Key:stagingKey})).catch(()=>{});}
    },
    async sign(userId) {
      const name='r2-'+randomUUID()+'.webp',stagingKey=`staging/${userId}/${name}`;
      const uploadUrl=await getSignedUrl(client,new PutObjectCommand({Bucket:bucket,Key:stagingKey,ContentType:'image/webp'}),{expiresIn:600});
      return {stagingKey,uploadUrl,previewUrl:publicBaseUrl.replace(/\/$/,'')+'/'+stagingKey};
    },
    async verify(stagingKey,userId) {
      if(typeof stagingKey!=='string'||!new RegExp(`^staging/${userId}/r2-[a-f0-9-]{36}\\.webp$`).test(stagingKey))throw invalid();
      try {
        const result=await client.send(new HeadObjectCommand({Bucket:bucket,Key:stagingKey}));
        if(!result.ContentLength||result.ContentLength>MAX_PHOTO_BYTES||result.ContentType!=='image/webp')throw invalid();
      } catch(error) {if(error.status)throw error;throw invalid();}
      try {
        const response=await client.send(new GetObjectCommand({Bucket:bucket,Key:stagingKey}),{abortSignal:AbortSignal.timeout(30000)});
        const chunks=[];let size=0;
        for await(const chunk of response.Body){size+=chunk.length;if(size>MAX_PHOTO_BYTES)throw invalid();chunks.push(chunk);}
        const bytes=await normalizePhoto(Buffer.concat(chunks),'image/webp');
        return {name:stagingKey.split('/').pop(),bytes};
      } catch(error) {if(error.status)throw error;throw invalid();}
    },
    async promote(name,bytes) {
      await client.send(new PutObjectCommand({Bucket:bucket,Key:key(name),Body:bytes,ContentType:'image/webp'}));
    },
    async discard(stagingKey) {await client.send(new DeleteObjectCommand({Bucket:bucket,Key:stagingKey}));},
    async write(bytes) {
      const name='r2-'+randomUUID()+'.webp';
      await client.send(new PutObjectCommand({Bucket:bucket,Key:key(name),Body:bytes,ContentType:'image/webp'}));return name;
    },
    async read(name) {
      if(!remote(name))return local.read(name);
      const result=await client.send(new GetObjectCommand({Bucket:bucket,Key:key(name)}));
      return Buffer.from(await result.Body.transformToByteArray());
    },
    async remove(name) {
      if(!name)return;
      if(!remote(name))return local.remove(name);
      await client.send(new DeleteObjectCommand({Bucket:bucket,Key:key(name)}));
    },
    isRemote:remote,
    async cleanupStaging(olderThan=Date.now()-24*3600000) {
      let continuationToken;
      do {
        const page=await client.send(new ListObjectsV2Command({Bucket:bucket,Prefix:'staging/',ContinuationToken:continuationToken}));
        for(const object of page.Contents||[])if(object.LastModified?.getTime()<olderThan)await this.discard(object.Key);
        continuationToken=page.NextContinuationToken;
      } while(continuationToken);
    }
  };
}
