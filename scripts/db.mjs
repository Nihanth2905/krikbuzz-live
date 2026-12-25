import 'dotenv/config'
import EmbeddedPostgres from 'embedded-postgres'
import fs from 'node:fs'
import path from 'node:path'
const u=new URL(process.env.DATABASE_URL)
if(u.hostname!=='localhost')throw Error('Local database only')
const databaseDir=path.resolve('.pgdata')
const pg=new EmbeddedPostgres({databaseDir,user:u.username,password:u.password,port:+u.port,persistent:true,authMethod:'scram-sha-256',initdbFlags:['--encoding=UTF8'],autoRehydrateSymlinks:true})
if(!fs.existsSync(path.join(databaseDir,'PG_VERSION')))await pg.initialise()
await pg.start()
try{await pg.createDatabase(u.pathname.slice(1))}catch(e){if(e.code!=='42P04')throw e}
console.log('Local database ready')
process.once('SIGINT',()=>pg.stop())
process.once('SIGTERM',()=>pg.stop())
