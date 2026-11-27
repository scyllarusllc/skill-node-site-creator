import {randomBytes,createCipheriv,createDecipheriv} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,existsSync,mkdirSync} from 'node:fs';
import path from 'node:path';

export function configStore(databaseFile) {
  const directory=path.dirname(databaseFile),keyPath=process.env.CONFIG_KEY_PATH||path.join(directory,'admin-config.key'),dataPath=process.env.CONFIG_PATH||path.join(directory,'admin-r2.enc');
  function key() {
    if(!existsSync(keyPath)) {mkdirSync(path.dirname(keyPath),{recursive:true,mode:0o700});try{writeFileSync(keyPath,randomBytes(32),{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;}}
    const value=readFileSync(keyPath);if(value.length!==32)throw Error('Invalid admin configuration key');return value;
  }
  return {
    read() {
      if(!existsSync(dataPath))return null;
      const bytes=readFileSync(dataPath),nonce=bytes.subarray(0,12),tag=bytes.subarray(12,28),payload=bytes.subarray(28);
      const cipher=createDecipheriv('aes-256-gcm',key(),nonce);cipher.setAuthTag(tag);
      return JSON.parse(Buffer.concat([cipher.update(payload),cipher.final()]).toString());
    },
    write(config) {
      const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key(),nonce),payload=Buffer.from(JSON.stringify(config));
      const encrypted=Buffer.concat([cipher.update(payload),cipher.final()]);
      const output=Buffer.concat([nonce,cipher.getAuthTag(),encrypted]);
      mkdirSync(path.dirname(dataPath),{recursive:true,mode:0o700});
      const temporary=dataPath+'.'+randomBytes(6).toString('hex');writeFileSync(temporary,output,{flag:'wx',mode:0o600});renameSync(temporary,dataPath);
    }
  };
}
