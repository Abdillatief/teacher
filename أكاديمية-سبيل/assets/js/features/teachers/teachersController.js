import { db } from '../../config/firebase.js';
import { collection, onSnapshot, query, where } from "https://www.gstatic.com/firebasejs/10.8.0/firebase-firestore.js";
import { animateTextCounter } from '../../shared/utils/helpers.js';

/**
 * Loads and real-time listens to stats for the teacher dashboard.
 * @param {object} teacher - The logged-in teacher object containing uid, hourly rates, etc.
 * @returns {function} Unsubscribe function to stop listening
 */
export function loadTeacherDashboardStats(teacher) {
  if (!teacher || !teacher.uid) return null;

  const teacherId = teacher.uid;
  const currentYearMonth = new Date().toISOString().substring(0, 7); // "YYYY-MM"

  let cachedStudents = [];
  let cachedSessions = [];

  const updateTodayCounters = () => {
    const arabicDays = ["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
    const todayArabic = arabicDays[new Date().getDay()];
    const todayStr = new Date().toISOString().split('T')[0];

    // Filter active students scheduled for today
    const activeStudentsToday = cachedStudents.filter(student => {
      if (student.status === "archived" || student.status === "Suspended") return false;
      
      const scheduleDays = (student.schedule && student.schedule.days) ? student.schedule.days : (student.sessionDays || []);
      const isScheduledToday = scheduleDays.includes(todayArabic);

      // or they have a postponed session for today in sessions
      const hasPostponedSessionToday = cachedSessions.some(sess => 
        sess.studentId === student.id && 
        sess.date === todayStr && 
        sess.status === "delayed"
      );

      return isScheduledToday || hasPostponedSessionToday;
    });

    const recordedSessionsCount = activeStudentsToday.filter(student => {
      return cachedSessions.some(sess => 
        sess.studentId === student.id && 
        (sess.date === todayStr || sess.postponedFrom === todayStr) &&
        (sess.status === "completed" || sess.status === "student_absent" || sess.status === "cancelled" || sess.status === "delayed")
      );
    }).length;

    const remainingSessionsCount = activeStudentsToday.length - recordedSessionsCount;

    const elTodayCount = document.getElementById('todaySessionsCount');
    const elTodayRemaining = document.getElementById('todaySessionsRemaining');

    if (elTodayCount) animateTextCounter(elTodayCount, `${activeStudentsToday.length} حصة`);
    if (elTodayRemaining) animateTextCounter(elTodayRemaining, `${remainingSessionsCount >= 0 ? remainingSessionsCount : 0} حصة`);
  };

  // 1. Listen to active students
  const studentsQuery = query(collection(db, "students"), where("teacherId", "==", teacherId));
  const unsubStudents = onSnapshot(studentsQuery, (snapshot) => {
    let studentCount = 0;
    cachedStudents = [];
    snapshot.forEach(doc => {
      const data = doc.data();
      cachedStudents.push({ id: doc.id, ...data });
      if (!data.archived && data.status !== 'archived') {
        studentCount++;
      }
    });
    
    const el = document.getElementById('totalStudents');
    if (el) animateTextCounter(el, `${studentCount} دارس`);

    updateTodayCounters();
  }, (err) => console.error("Error listening to students stats:", err));

  // 2. Listen to sessions
  const sessionsQuery = query(collection(db, "sessions"), where("teacherId", "==", teacherId));
  const unsubSessions = onSnapshot(sessionsQuery, (snapshot) => {
    let totalMinutes = 0;
    let sessionCount = 0;
    let currentSalary = 0;
    cachedSessions = [];

    snapshot.forEach(doc => {
      const session = doc.data();
      cachedSessions.push({ id: doc.id, ...session });
      
      // Filter for current month sessions
      if (session.date && session.date.startsWith(currentYearMonth)) {
        const isCompleted = session.status === "completed";
        const isUnexcusedAbsent = session.status === "student_absent" && session.absenceType === "unexcused";
        
        if (isCompleted || isUnexcusedAbsent) {
          sessionCount++;
          
          const duration = parseInt(session.duration) || 0;
          totalMinutes += duration;

          // Calculate wage for this session
          let rate = 0;
          if (session.type === "group") {
            rate = teacher.hourlyRateGroup || teacher.hourlyRate || 120;
          } else {
            rate = teacher.hourlyRateIndividual || teacher.hourlyRate || 100;
          }
          
          currentSalary += (duration / 60) * rate;
        }
      }
    });

    const totalHours = totalMinutes / 60;

    const elHours = document.getElementById('totalMonthHours');
    const elSessions = document.getElementById('totalMonthSessions');
    const elSalary = document.getElementById('currentMonthSalary');

    if (elHours) animateTextCounter(elHours, `${totalHours.toFixed(2)} ساعة`);
    if (elSessions) animateTextCounter(elSessions, `${sessionCount} حصة`);
    if (elSalary) animateTextCounter(elSalary, `${currentSalary.toFixed(2)} ج.م`);

    updateTodayCounters();
  }, (err) => console.error("Error listening to sessions stats:", err));

  // Return a combined unsubscribe function
  return () => {
    if (unsubStudents) unsubStudents();
    if (unsubSessions) unsubSessions();
  };
}
