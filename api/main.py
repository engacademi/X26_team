import os
from secrets import compare_digest

import pymysql
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/health")
def health(authorization: str = Header(default="")):
    token = os.environ.get("FIK_SERVICE_TOKEN")
    if not token:
        raise HTTPException(503, "Service token missing")
    if not compare_digest(authorization.encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "Unauthorized")

    try:
        with pymysql.connect(
            host=os.environ["MYSQLHOST"],
            port=int(os.environ["MYSQLPORT"]),
            user=os.environ["MYSQLUSER"],
            password=os.environ["MYSQLPASSWORD"],
            database=os.environ["MYSQLDATABASE"],
            connect_timeout=4, read_timeout=4, write_timeout=4,
        ) as db:
            with db.cursor() as cursor:
                cursor.execute("SELECT 1")
                if cursor.fetchone() != (1,):
                    raise HTTPException(503, "Unexpected database response")
    except (KeyError, ValueError, pymysql.MySQLError):
        raise HTTPException(503, "Database unavailable") from None

    return JSONResponse({"database": "ok"}, headers={"Cache-Control": "no-store"})
