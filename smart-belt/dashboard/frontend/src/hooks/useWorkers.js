import { useCallback, useEffect, useState } from 'react';
import * as workerService from '../services/workerService';
import { errorMessage } from '../services/api';

export function useWorkers() {
  const [workers, setWorkers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const reload = useCallback(async () => {
    try {
      setWorkers(await workerService.getWorkers());
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Không tải được danh sách công nhân'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const create = useCallback(async (data) => {
    const created = await workerService.createWorker(data);
    await reload();
    return created;
  }, [reload]);

  const update = useCallback(async (id, data) => {
    const updated = await workerService.updateWorker(id, data);
    await reload();
    return updated;
  }, [reload]);

  const remove = useCallback(async (id) => {
    await workerService.deleteWorker(id);
    await reload();
  }, [reload]);

  return { workers, loading, error, reload, create, update, remove };
}
