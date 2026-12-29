"""Short-lived encrypted OAuth secrets shared across API and worker processes."""
import os
from cryptography.fernet import Fernet, InvalidToken
from redis.exceptions import RedisError
from app.core.monitoring import store


def enabled():
    return bool(os.getenv("REDIS_URL") and os.getenv("TASK_QUEUE_KEY"))


def bucket(uid, kind):
    return f"career:github:{uid}:{kind}"


def put(uid, kind, handle, value, ttl):
    client = store()
    name = bucket(uid,kind)
    key = name + ":" + handle
    data = Fernet(os.environ["TASK_QUEUE_KEY"]).encrypt(value.encode())
    with client.pipeline() as pipe:
        pipe.set(key, data, ex=ttl)
        pipe.sadd(name,handle)
        pipe.expire(name,ttl)
        pipe.execute()


def read(uid, kind, handle, consume=False):
    key = bucket(uid,kind)+":"+handle
    client = store()
    data = client.getdel(key) if consume else client.get(key)
    if data:
        try:
            return Fernet(os.environ["TASK_QUEUE_KEY"]).decrypt(data.encode()).decode()
        except InvalidToken:
            return None


def clear(uid, handle=None):
    client = store()
    if handle:
        client.delete(bucket(uid,"grant")+":"+handle)
        return
    for kind in ("state","grant"):
        name = bucket(uid,kind)
        keys = [name+":"+h for h in client.smembers(name)]
        client.delete(name,*keys)


def rate(uid):
    client = store()
    key = bucket(uid,"rate")
    with client.pipeline() as pipe:
        pipe.incr(key)
        pipe.expire(key,300,nx=True)
        return pipe.execute()[0]<=5
