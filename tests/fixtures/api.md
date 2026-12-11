# API reference

The Demo client API.

## `db.connect()`

Open a store and return a connection.

```python
conn = db.connect("graph.rl")
conn.execute("RETURN 1")
```

Note: `db.connect()` is deprecated. Use `db.open()` instead.

## `Store`

A `Store` holds nodes. The `server.port` config key sets the port.

```python
s = Store()
```

## GET /health

Returns ok.

```
GET /health
```
